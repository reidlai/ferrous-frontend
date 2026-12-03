import type { CopilotThought, CreditProposal, OrderCase, ToolCallBadge } from '$lib/api/orders';

export interface CopilotSkill {
	name: string;
	slashCommand: string;
	description: string;
	allowedTools: string[];
}

export interface CopilotMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	skillUsed?: string | null;
	latencyMs?: number;
	timestamp: string;
}

export interface CopilotQueryPayload {
	order: OrderCase;
	prompt: string;
	messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
	skill?: string | null;
	token: string | null;
}

export interface CopilotQueryResult {
	orderId: string;
	reply: string;
	skillUsed: string | null;
	mode: string;
	latencyMs: number;
	thoughtSteps: CopilotThought[];
	toolCalls: ToolCallBadge[];
	proposal?: CreditProposal;
}

export const DEFAULT_COPILOT_SKILLS: CopilotSkill[] = [
	{
		name: 'order-investigation',
		slashCommand: '/order-investigation',
		description: 'Diagnose order status, shipment milestones, carrier delay, and customer history.',
		allowedTools: ['api_get_order_details', 'api_get_tracking', 'transcripts_rag', 'policy_rag']
	},
	{
		name: 'courtesy-credit',
		slashCommand: '/courtesy-credit',
		description: 'Evaluate delay criteria against SOPs and draft a sandboxed HITL credit proposal.',
		allowedTools: ['policy_rag', 'api_get_order_details', 'api_get_tracking', 'api_submit_credit_command']
	},
	{
		name: 'carrier-escalation',
		slashCommand: '/carrier-escalation',
		description: 'Detect carrier SLA breach patterns and prepare a carrier dispute escalation.',
		allowedTools: ['api_get_order_details', 'api_get_tracking', 'policy_rag', 'transcripts_rag']
	}
];

function authHeaders(token: string | null): Record<string, string> {
	const trimmed = typeof token === 'string' ? token.trim() : '';
	return trimmed ? { Authorization: `Bearer ${trimmed}` } : {};
}

export async function fetchCopilotSkills(
	token: string | null = null,
	fetcher: typeof fetch = (...args) => globalThis.fetch(...args)
): Promise<CopilotSkill[]> {
	const response = await fetcher('/v1/skills', {
		method: 'GET',
		headers: authHeaders(token)
	});
	if (!response.ok) {
		throw new Error(`Failed to fetch skills (${response.status})`);
	}
	const raw = (await response.json()) as {
		skills?: Array<{
			name: string;
			slash_command: string;
			description: string;
			allowed_tools: string[];
		}>;
	};
	return (raw.skills ?? []).map((s) => ({
		name: s.name,
		slashCommand: s.slash_command,
		description: s.description,
		allowedTools: Array.isArray(s.allowed_tools) ? s.allowed_tools : []
	}));
}

/** Client budget slightly above ferrous-agent LIVE_LLM_TIMEOUT (25s) so the UI clears if the proxy stalls. */
export const COPILOT_QUERY_TIMEOUT_MS = 32_000;

function mergeAbortSignals(
	external: AbortSignal | undefined,
	timeoutMs: number
): { signal: AbortSignal; clear: () => void } {
	const controller = new AbortController();
	const onExternalAbort = () => controller.abort();
	if (external) {
		if (external.aborted) {
			controller.abort();
		} else {
			external.addEventListener('abort', onExternalAbort, { once: true });
		}
	}
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	return {
		signal: controller.signal,
		clear: () => {
			clearTimeout(timer);
			if (external) external.removeEventListener('abort', onExternalAbort);
		}
	};
}

export async function sendCopilotQuery(
	payload: CopilotQueryPayload,
	fetcher: typeof fetch = (...args) => globalThis.fetch(...args),
	signal?: AbortSignal
): Promise<CopilotQueryResult> {
	const prompt = payload.prompt.trim();
	if (!prompt) {
		throw new Error('Query prompt cannot be empty.');
	}

	const proposedCreditBrl =
		typeof payload.order.proposal?.amountBrl === 'number' &&
		Number.isFinite(payload.order.proposal.amountBrl) &&
		payload.order.proposal.amountBrl > 0
			? payload.order.proposal.amountBrl
			: undefined;

	const { signal: mergedSignal, clear } = mergeAbortSignals(signal, COPILOT_QUERY_TIMEOUT_MS);
	let response: Response;
	try {
		response = await fetcher('/v1/chat/messages', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...authHeaders(payload.token)
			},
			body: JSON.stringify({
				order_id: payload.order.orderId,
				prompt,
				messages: payload.messages ?? [],
				skill: payload.skill ?? null,
				order_context: {
					orderStatus: payload.order.orderStatus ?? 'shipped',
					slaBadgeText: payload.order.slaBadgeText,
					carrier: payload.order.carrier,
					route: payload.order.route,
					customerName: payload.order.customerName,
					customerLtvBrl: payload.order.customerLtvBrl,
					...(proposedCreditBrl !== undefined ? { proposedCreditBrl } : {})
				}
			}),
			signal: mergedSignal
		});
	} catch (err) {
		clear();
		if (mergedSignal.aborted && !(signal?.aborted)) {
			throw new Error(
				`Copilot query timed out after ${Math.round(COPILOT_QUERY_TIMEOUT_MS / 1000)}s. Try again or stop the turn.`,
				{ cause: err }
			);
		}
		throw err;
	}
	clear();

	if (!response.ok) {
		let message = `Copilot query failed (${response.status})`;
		try {
			const err = (await response.json()) as { message?: string };
			if (err?.message) message = err.message;
		} catch {
			// keep fallback message
		}
		throw new Error(message);
	}

	const raw = (await response.json()) as {
		order_id: string;
		reply: string;
		skill_used?: string | null;
		mode?: string;
		latency_ms?: number;
		thought_steps?: Array<{ id: string; step: string; detail: string; duration_ms: number }>;
		tool_calls?: Array<{ id: string; tool: string; status: string; latency_ms: number }>;
		proposal?: {
			id: string;
			amount_brl: number;
			formatted_amount: string;
			reason: string;
			policy_code: string;
		} | null;
	};

	return {
		orderId: raw.order_id ?? payload.order.orderId,
		reply: raw.reply,
		skillUsed: raw.skill_used ?? null,
		mode: raw.mode ?? 'skill-engine',
		latencyMs: typeof raw.latency_ms === 'number' ? raw.latency_ms : 1,
		thoughtSteps: (raw.thought_steps ?? []).map((t) => ({
			id: t.id,
			step: t.step,
			detail: t.detail,
			durationMs: t.duration_ms
		})),
		toolCalls: (raw.tool_calls ?? []).map((tc) => ({
			id: tc.id,
			tool: tc.tool,
			status: tc.status === 'warn' || tc.status === 'error' ? tc.status : 'ok',
			latencyMs: tc.latency_ms
		})),
		proposal: raw.proposal
			? {
					id: raw.proposal.id,
					amountBrl: raw.proposal.amount_brl,
					formattedAmount: raw.proposal.formatted_amount,
					reason: raw.proposal.reason,
					policyCode: raw.proposal.policy_code
				}
			: undefined
	};
}
