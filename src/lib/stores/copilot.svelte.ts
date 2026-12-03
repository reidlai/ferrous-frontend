import {
	DEFAULT_COPILOT_SKILLS,
	fetchCopilotSkills,
	sendCopilotQuery,
	type CopilotMessage,
	type CopilotSkill
} from '$lib/api/copilot';
import type { CopilotThought, OrderCase, ToolCallBadge } from '$lib/api/orders';

export function createCopilotStore() {
	let skills = $state<CopilotSkill[]>(DEFAULT_COPILOT_SKILLS);
	let messagesByOrder = $state<Record<string, CopilotMessage[]>>({});
	let extraThoughtsByOrder = $state<Record<string, CopilotThought[]>>({});
	let extraToolCallsByOrder = $state<Record<string, ToolCallBadge[]>>({});
	let isSubmitting = $state<boolean>(false);
	let errorMessage = $state<string | null>(null);
	let activeController: AbortController | null = null;
	let msgCounter = 1;

	function abort() {
		if (activeController) {
			activeController.abort();
			activeController = null;
		}
		isSubmitting = false;
	}

	return {
		get skills() {
			return skills;
		},
		get isSubmitting() {
			return isSubmitting;
		},
		get errorMessage() {
			return errorMessage;
		},

		messagesFor(orderId: string): CopilotMessage[] {
			return messagesByOrder[orderId] ?? [];
		},

		extraThoughtsFor(orderId: string): CopilotThought[] {
			return extraThoughtsByOrder[orderId] ?? [];
		},

		extraToolCallsFor(orderId: string): ToolCallBadge[] {
			return extraToolCallsByOrder[orderId] ?? [];
		},

		abort,

		async loadSkills(token: string | null = null, fetcher?: typeof fetch): Promise<boolean> {
			try {
				const loaded = await fetchCopilotSkills(token, fetcher);
				if (loaded.length > 0) {
					skills = loaded;
					return true;
				}
				return false;
			} catch {
				return false;
			}
		},

		async submitQuery(
			order: OrderCase,
			prompt: string,
			token: string | null,
			options: { skill?: string | null; fetcher?: typeof fetch } = {}
		): Promise<boolean> {
			const trimmed = prompt.trim();
			if (!trimmed) return false;

			abort();
			errorMessage = null;
			isSubmitting = true;
			const controller = new AbortController();
			activeController = controller;

			const priorHistory = (messagesByOrder[order.orderId] ?? []).map((m) => ({
				role: m.role,
				content: m.content
			}));
			const userMsg: CopilotMessage = {
				id: `msg-u-${msgCounter++}`,
				role: 'user',
				content: trimmed,
				skillUsed: options.skill ?? null,
				timestamp: new Date().toISOString()
			};
			messagesByOrder[order.orderId] = [...(messagesByOrder[order.orderId] ?? []), userMsg];

			try {
				const result = await sendCopilotQuery(
					{
						order,
						prompt: trimmed,
						messages: priorHistory,
						skill: options.skill ?? null,
						token
					},
					options.fetcher,
					controller.signal
				);

				if (controller.signal.aborted) {
					return false;
				}

				const assistantMsg: CopilotMessage = {
					id: `msg-a-${msgCounter++}`,
					role: 'assistant',
					content: result.reply,
					skillUsed: result.skillUsed,
					latencyMs: result.latencyMs,
					timestamp: new Date().toISOString()
				};
				messagesByOrder[order.orderId] = [
					...(messagesByOrder[order.orderId] ?? []),
					assistantMsg
				];

				if (result.thoughtSteps.length > 0) {
					extraThoughtsByOrder[order.orderId] = [
						...(extraThoughtsByOrder[order.orderId] ?? []),
						...result.thoughtSteps
					];
				}
				if (result.toolCalls.length > 0) {
					extraToolCallsByOrder[order.orderId] = [
						...(extraToolCallsByOrder[order.orderId] ?? []),
						...result.toolCalls
					];
				}
				return true;
			} catch (err) {
				if (controller.signal.aborted) {
					return false;
				}
				const message = err instanceof Error ? err.message : 'Copilot query failed.';
				errorMessage = message;
				const timedOutAssistant: CopilotMessage = {
					id: `msg-a-${msgCounter++}`,
					role: 'assistant',
					content: message.includes('timed out')
						? 'The live assistant did not respond in time. Try again, or ask about the HITL credit amount on this order.'
						: `Copilot could not complete that turn: ${message}`,
					skillUsed: options.skill ?? null,
					timestamp: new Date().toISOString()
				};
				messagesByOrder[order.orderId] = [
					...(messagesByOrder[order.orderId] ?? []),
					timedOutAssistant
				];
				return false;
			} finally {
				if (activeController === controller) {
					activeController = null;
					isSubmitting = false;
				}
			}
		},

		reset() {
			abort();
			messagesByOrder = {};
			extraThoughtsByOrder = {};
			extraToolCallsByOrder = {};
			errorMessage = null;
		}
	};
}

export const copilotStore = createCopilotStore();
