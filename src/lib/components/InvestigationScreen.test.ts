import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({
	goto: vi.fn().mockResolvedValue(undefined)
}));

import InvestigationScreen from './InvestigationScreen.svelte';
import StudioShell from './StudioShell.svelte';
import {
	SESSION_EXPIRED_NOTICE,
	authReturn
} from '$lib/stores/auth-return.svelte';
import {
	COPILOT_STOPPED_REPLY,
	createCopilotStore
} from '$lib/stores/copilot.svelte';
import { createInvestigationStore } from '$lib/stores/investigation.svelte';
import { createSessionStore } from '$lib/stores/session.svelte';
import { createWorkspaceStore } from '$lib/stores/workspace.svelte';

function makeExpiredJwt(): string {
	const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	const body = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 120 }))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	return `${header}.${body}.sig`;
}

describe('InvestigationScreen', () => {
	let sessionStore: ReturnType<typeof createSessionStore>;
	let store: ReturnType<typeof createInvestigationStore>;

	beforeEach(() => {
		authReturn.clear();
		sessionStore = createSessionStore();
		sessionStore.login({
			token: 'jwt-test-token',
			username: 'carlos.support',
			role: 'customer_specialist',
			tenant: 'SP-01'
		});
		store = createInvestigationStore();
	});

	it('renders 3-column layout (240px queue, flex-1 canvas, 420px copilot), SLA badge, LTV, and itemized goods', () => {
		render(InvestigationScreen, { props: { sessionStore, store } });

		const leftQueue = screen.getByTestId('investigation-left-queue');
		const middleCanvas = screen.getByTestId('investigation-middle-canvas');
		const rightCopilot = screen.getByTestId('investigation-right-copilot');

		expect(leftQueue).toHaveClass('lg:w-[240px]');
		expect(middleCanvas).toHaveClass('flex-1');
		expect(rightCopilot).toHaveClass('lg:w-[420px]');

		expect(screen.getByTestId('sla-status-badge')).toHaveTextContent('SLA BREACHED (+8.4 Days)');
		expect(screen.getByTestId('customer-ltv-card')).toHaveTextContent('R$ 4.820,50');
		expect(screen.getByTestId('customer-ltv-card')).toHaveTextContent('Mariana Oliveira');

		const goods = screen.getByTestId('itemized-goods-list');
		expect(goods).toHaveTextContent('Cafeteira Expresso Oster PrimaLatte II');
		expect(goods).toHaveTextContent('Conjunto Xícaras Porcelana 6 Peças');
	});

	it('toggles customer review between Portuguese and English with 1 click', async () => {
		render(InvestigationScreen, { props: { sessionStore, store } });

		const reviewText = screen.getByTestId('customer-review-text');
		const toggleBtn = screen.getByTestId('translation-toggle-btn');

		expect(reviewText).toHaveTextContent('Comprei a cafeteira para o aniversário da minha mãe');
		expect(toggleBtn).toHaveTextContent('Translate to English');
		expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(toggleBtn);
		expect(reviewText).toHaveTextContent(
			'I bought the espresso maker for my mother’s birthday'
		);
		expect(toggleBtn).toHaveTextContent('Show Original (PT-BR)');
		expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(toggleBtn);
		expect(reviewText).toHaveTextContent('Comprei a cafeteira para o aniversário da minha mãe');
	});

	it('renders ThoughtAccordion on the content pane with collapsible steps, latency pills, and tool call badges', async () => {
		render(InvestigationScreen, { props: { sessionStore, store } });

		const canvas = screen.getByTestId('investigation-middle-canvas');
		const thoughtHitl = screen.getByTestId('canvas-thought-hitl');
		expect(canvas).toContainElement(thoughtHitl);

		const accordionToggle = screen.getByTestId('thought-accordion-toggle');
		expect(accordionToggle).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByTestId('thought-total-latency')).toHaveTextContent('101ms');
		expect(screen.getByTestId('thought-accordion-body')).toBeInTheDocument();
		expect(screen.getByTestId('investigation-right-copilot')).not.toContainElement(
			screen.getByTestId('thought-accordion')
		);

		const toolBadges = screen.getAllByTestId('tool-call-badge');
		expect(toolBadges).toHaveLength(3);
		expect(toolBadges[0]).toHaveTextContent('olist.orders.get_telemetry');
		expect(toolBadges[0]).toHaveTextContent('38ms');

		const thoughtBody = screen.getByTestId('thought-accordion-body');
		expect(thoughtBody).toHaveTextContent(
			'Compare carrier tracking scans with promised delivery SLA'
		);
		expect(thoughtBody).not.toHaveTextContent('Apache Iggy');
		expect(thoughtBody).not.toHaveTextContent('TiDB');

		await fireEvent.click(accordionToggle);
		expect(accordionToggle).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByTestId('thought-accordion-body')).not.toBeInTheDocument();
	});

	it('always shows AD-17 Issued / Remaining / Cap on the HITL hint (including Issued R$ 0,00)', () => {
		render(InvestigationScreen, { props: { sessionStore, store } });
		const hint = screen.getByTestId('hitl-ad17-hint');
		expect(hint).toHaveTextContent('Issued R$ 0,00');
		expect(hint).toHaveTextContent('Remaining R$ 20,00');
		expect(hint).toHaveTextContent('Cap R$ 20,00');
	});

	it('defaults Approve to AD-17 cap R$ 20,00 when policy suggests R$ 29,80, guards double-submit, and shows amber toast', async () => {
		let resolveFetch!: (value: Response) => void;
		const pendingResponse = new Promise<Response>((resolve) => {
			resolveFetch = resolve;
		});
		const mockFetch = vi.fn(() => pendingResponse) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		expect(screen.getByTestId('hitl-suggested-amount')).toHaveTextContent('R$ 29,80');
		expect(screen.getByTestId('hitl-approve-amount-input')).toHaveValue(20);
		const approveBtn = screen.getByTestId('hitl-approve-btn');
		expect(approveBtn).toHaveTextContent('Approve R$ 20,00 Credit');
		expect(screen.getByTestId('hitl-dismiss-btn')).toHaveTextContent('Dismiss');

		// First click starts submission; second click is guarded.
		await fireEvent.click(approveBtn);
		expect(approveBtn).toBeDisabled();
		expect(approveBtn).toHaveAttribute('aria-busy', 'true');
		expect(approveBtn).toHaveTextContent('Approving R$ 20,00...');
		expect(screen.getByTestId('hitl-dismiss-btn')).toBeDisabled();
		await fireEvent.click(approveBtn);
		expect(mockFetch).toHaveBeenCalledTimes(1);

		const [url, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
		expect(url).toBe('/api/v1/commands/orders/issue-credit');
		expect(init.method).toBe('POST');
		expect(init.headers).toMatchObject({
			Authorization: 'Bearer jwt-test-token',
			'Content-Type': 'application/json'
		});
		expect(JSON.parse(init.body as string)).toEqual({
			order_id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
			amount_cents: 2000,
			reason: 'SLA breach (+8.4 Days) courtesy freight & retention credit'
		});

		resolveFetch(
			new Response(
				JSON.stringify({
					command_id: 'cmd-94821',
					status: 'ACCEPTED',
					timestamp: '2026-11-14T02:30:00Z'
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		expect(await screen.findByTestId('hitl-proposal-approved')).toHaveTextContent(
			'Approved · R$ 20,00 Credit Dispatched'
		);
		const toast = await screen.findByTestId('amber-toast');
		expect(toast).toHaveAttribute('role', 'status');
		expect(toast).toHaveTextContent('Courtesy credit R$ 20,00 issued');

		await fireEvent.click(screen.getByTestId('toast-dismiss-btn'));
		expect(screen.queryByTestId('amber-toast')).not.toBeInTheDocument();
	});

	it('lets the operator override the approve amount and maps cap errors to BRL', async () => {
		const mockFetch = vi.fn(async () =>
			new Response(
				JSON.stringify({
					detail:
						'Courtesy credit of 2980 cents exceeds maximum allowed limit of 2000 cents ($20.00)'
				}),
				{ status: 400, headers: { 'Content-Type': 'application/json' } }
			)
		) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		const amountInput = screen.getByTestId('hitl-approve-amount-input');
		await fireEvent.input(amountInput, { target: { value: '18.5' } });
		expect(screen.getByTestId('hitl-approve-btn')).toHaveTextContent('Approve R$ 18,50 Credit');

		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));
		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalled();
		});
		const body = JSON.parse(
			String((mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body)
		);
		expect(body.amount_cents).toBe(1850);

		const errorAlert = await screen.findByTestId('hitl-proposal-error');
		expect(errorAlert).toHaveTextContent('R$ 29,80');
		expect(errorAlert).toHaveTextContent('R$ 20,00');
		expect(errorAlert).not.toHaveTextContent('cents');
		expect(errorAlert).not.toHaveTextContent('$20.00');
	});

	it('blocks Approve client-side when the override exceeds R$ 20,00', async () => {
		const mockFetch = vi.fn() as unknown as typeof fetch;
		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		await fireEvent.input(screen.getByTestId('hitl-approve-amount-input'), {
			target: { value: '29.8' }
		});
		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));

		const errorAlert = await screen.findByTestId('hitl-proposal-error');
		expect(errorAlert).toHaveTextContent('R$ 29,80');
		expect(errorAlert).toHaveTextContent('R$ 20,00');
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('explains cumulative AD-17 when already issued credit leaves too little headroom', async () => {
		const base = createInvestigationStore();
		const issuedStore = createInvestigationStore(
			base.orders.map((order, index) =>
				index === 0 ? { ...order, courtesyCreditBrl: 15 } : { ...order }
			)
		);
		const mockFetch = vi.fn() as unknown as typeof fetch;
		render(InvestigationScreen, {
			props: { sessionStore, store: issuedStore, fetcher: mockFetch }
		});

		expect(screen.getByTestId('order-courtesy-credit-badge')).toHaveTextContent('R$ 15,00');
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Issued R$ 15,00');
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Remaining R$ 5,00');
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Cap R$ 20,00');
		// Default approve amount clamps to remaining headroom.
		expect(screen.getByTestId('hitl-approve-amount-input')).toHaveValue(5);
		expect(screen.getByTestId('hitl-approve-btn')).toHaveTextContent('Approve R$ 5,00 Credit');

		await fireEvent.input(screen.getByTestId('hitl-approve-amount-input'), {
			target: { value: '10' }
		});
		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));

		const errorAlert = await screen.findByTestId('hitl-proposal-error');
		expect(errorAlert).toHaveTextContent('R$ 10,00');
		expect(errorAlert).toHaveTextContent('R$ 25,00');
		expect(errorAlert).toHaveTextContent('already issued R$ 15,00');
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('clears a stale API cap error when the operator edits the approve amount', async () => {
		const mockFetch = vi.fn(async () =>
			new Response(
				JSON.stringify({
					detail:
						'Approving R$ 10,00 would bring cumulative courtesy credit to R$ 30,00 (already issued R$ 20,00), exceeding the AD-17 maximum of R$ 20,00. Reduce the amount and try again.'
				}),
				{ status: 400, headers: { 'Content-Type': 'application/json' } }
			)
		) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));
		// Hydrate Issued to cap — error becomes exhausted copy; Approve stays blocked.
		expect(await screen.findByTestId('hitl-proposal-error')).toHaveTextContent(
			'AD-17 cap already reached'
		);
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Issued R$ 20,00');
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Remaining R$ 0,00');
		expect(screen.getByTestId('order-courtesy-credit-badge')).toHaveTextContent('R$ 20,00');
		expect(screen.getByTestId('hitl-approve-btn')).toBeDisabled();
		expect(screen.getByTestId('hitl-approve-amount-input')).toBeDisabled();
	});

	it('blocks Approve and clamps amount when AD-17 remaining is already zero', () => {
		const base = createInvestigationStore();
		const exhausted = createInvestigationStore(
			base.orders.map((order, index) =>
				index === 0 ? { ...order, courtesyCreditBrl: 20 } : { ...order }
			)
		);
		render(InvestigationScreen, {
			props: { sessionStore, store: exhausted, fetcher: vi.fn() as unknown as typeof fetch }
		});

		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Remaining R$ 0,00');
		expect(screen.getByTestId('hitl-ad17-hint')).toHaveTextContent('Cap already reached');
		expect(screen.getByTestId('hitl-approve-amount-input')).toHaveValue(0);
		expect(screen.getByTestId('hitl-approve-btn')).toBeDisabled();
	});

	it('displays an error alert when credit POST fails and allows retry', async () => {
		const mockFetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ message: 'Policy guardrail timeout' }), {
					status: 502,
					headers: { 'Content-Type': 'application/json' }
				})
			)
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ commandId: 'cmd-retry', status: 'ISSUED' }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));
		const errorAlert = await screen.findByTestId('hitl-proposal-error');
		expect(errorAlert).toHaveAttribute('role', 'alert');
		expect(errorAlert).toHaveTextContent('Policy guardrail timeout');

		// Retry succeeds
		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));
		expect(await screen.findByTestId('hitl-proposal-approved')).toBeInTheDocument();
		expect(mockFetch).toHaveBeenCalledTimes(2);
	});

	it('dismisses proposal without calling API, isolates per-order state, and blocks approveProposal on dismissed order', async () => {
		const mockFetch = vi.fn() as unknown as typeof fetch;
		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		await fireEvent.click(screen.getByTestId('hitl-dismiss-btn'));
		expect(screen.getByTestId('hitl-proposal-dismissed')).toBeInTheDocument();
		expect(mockFetch).not.toHaveBeenCalled();

		// Switching to another order shows its own pending proposal
		await fireEvent.click(screen.getByTestId('queue-order-OL-94790-RJ'));
		expect(screen.getByTestId('sla-status-badge')).toHaveTextContent('AT RISK (+1.2 Days)');
		expect(screen.getByTestId('hitl-approve-btn')).toHaveTextContent('Approve R$ 15,00 Credit');

		// Switching back preserves dismissed state and approveProposal is blocked
		await fireEvent.click(screen.getByTestId('queue-order-OL-94821-SP'));
		expect(screen.getByTestId('hitl-proposal-dismissed')).toBeInTheDocument();
		const approved = await store.approveProposal(sessionStore.token, mockFetch);
		expect(approved).toBe(false);
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('redirects to login with return-to HITL when session token is missing on Approve', async () => {
		sessionStore.logout();
		const mockFetch = vi.fn() as unknown as typeof fetch;
		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));

		await waitFor(() => {
			expect(authReturn.pending).toMatchObject({
				path: '/investigation',
				orderId: 'OL-94821-SP',
				action: 'hitl-approve',
				notice: SESSION_EXPIRED_NOTICE
			});
		});
		expect(sessionStore.authenticated).toBe(false);
		expect(mockFetch).not.toHaveBeenCalled();
		expect(screen.queryByTestId('hitl-proposal-error')).not.toBeInTheDocument();
	});

	it('redirects to login when Approve gets 401 Unauthorized', async () => {
		const mockFetch = vi.fn(async () =>
			new Response(JSON.stringify({ message: 'token expired' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' }
			})
		) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });
		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));

		await waitFor(() => {
			expect(sessionStore.authenticated).toBe(false);
		});
		expect(screen.queryByTestId('hitl-proposal-error')).not.toBeInTheDocument();
		expect(authReturn.pending?.orderId).toBe('OL-94821-SP');
		expect(authReturn.pending?.action).toBe('hitl-approve');
	});

	it('redirects to login when Approve network-fails with an expired JWT', async () => {
		sessionStore.login({
			token: makeExpiredJwt(),
			username: 'carlos.support',
			role: 'customer_specialist',
			tenant: 'SP-01'
		});
		const mockFetch = vi.fn(async () => {
			throw new TypeError('Failed to fetch');
		}) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });
		store.selectOrder('OL-94790-RJ');
		await fireEvent.click(screen.getByTestId('hitl-approve-btn'));

		await waitFor(() => {
			expect(sessionStore.authenticated).toBe(false);
		});
		expect(authReturn.pending).toMatchObject({
			path: '/investigation',
			orderId: 'OL-94790-RJ',
			action: 'hitl-approve'
		});
		expect(screen.queryByTestId('hitl-proposal-error')).not.toBeInTheDocument();
	});

	it('restores the HITL order after re-login via StudioShell auth-return', async () => {
		authReturn.setPending({
			path: '/investigation',
			orderId: 'OL-94790-RJ',
			action: 'hitl-approve',
			notice: SESSION_EXPIRED_NOTICE
		});
		sessionStore.logout();
		const workspaceStore = createWorkspaceStore('/radar');

		render(StudioShell, { props: { sessionStore, workspaceStore } });
		expect(screen.queryByTestId('screen-investigation')).not.toBeInTheDocument();

		sessionStore.login({
			token: 'jwt-fresh',
			username: 'carlos.support',
			role: 'customer_specialist',
			tenant: 'SP-01'
		});

		await waitFor(() => {
			expect(screen.getByTestId('screen-investigation')).toBeInTheDocument();
			expect(screen.getByTestId('hitl-approve-btn')).toHaveTextContent('Approve R$ 15,00 Credit');
		});
		expect(authReturn.pending).toBeNull();
	});

	it('renders InvestigationScreen inside StudioShell when active path is /investigation', () => {
		const workspaceStore = createWorkspaceStore('/investigation');
		render(StudioShell, { props: { sessionStore, workspaceStore } });

		expect(screen.getByTestId('screen-investigation')).toBeInTheDocument();
		expect(screen.getByTestId('hitl-proposal-card')).toBeInTheDocument();
	});

	it('renders 9-table Olist lifecycle timeline, payment legs, customer geo, and seller/freight details', () => {
		render(InvestigationScreen, { props: { sessionStore, store } });

		expect(screen.getByTestId('olist-lifecycle-timeline')).toBeInTheDocument();
		expect(screen.getByTestId('olist-customer-geo')).toHaveTextContent('CEP 01310');
		expect(screen.getByTestId('order-payments-card')).toBeInTheDocument();
		expect(screen.getByTestId('payment-leg-1')).toHaveTextContent('credit_card');
		expect(screen.getByTestId('payment-leg-2')).toHaveTextContent('voucher');
		expect(screen.getByTestId('itemized-goods-list')).toHaveTextContent('small_appliances');
		expect(screen.getByTestId('itemized-goods-list')).toHaveTextContent('Curitiba/PR');
	});

	it('surfaces a clear order total (merchandise + freight) matching payment legs', () => {
		render(InvestigationScreen, { props: { sessionStore, store } });

		const totalCard = screen.getByTestId('order-total-card');
		expect(totalCard).toBeInTheDocument();
		expect(screen.getByTestId('order-goods-subtotal')).toHaveTextContent('R$ 1.338,00');
		expect(screen.getByTestId('order-freight-total')).toHaveTextContent('R$ 44,30');
		expect(screen.getByTestId('order-total-value')).toHaveTextContent('R$ 1.382,30');
		expect(screen.getByTestId('itemized-goods-list').parentElement).toContainElement(totalCard);
	});

	it('keeps query sticky at bottom, hides skills until /, and runs slash skills without Thought/HITL in the sidecar', async () => {
		const mockFetchFn = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					order_id: 'OL-94821-SP',
					reply: '[Skill: /order-investigation] Carrier scan stalled in Cajamar.',
					skill_used: 'order-investigation',
					mode: 'llm',
					latency_ms: 14,
					thought_steps: [],
					tool_calls: []
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);
		const mockFetch = mockFetchFn as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		const sidecar = screen.getByTestId('investigation-right-copilot');
		const composer = screen.getByTestId('copilot-sticky-composer');
		expect(sidecar).toContainElement(composer);
		expect(screen.queryByTestId('copilot-skills-bar')).not.toBeInTheDocument();
		expect(screen.queryByTestId('skill-pill-order-investigation')).not.toBeInTheDocument();
		expect(screen.queryByTestId('copilot-slash-menu')).not.toBeInTheDocument();
		expect(sidecar).not.toContainElement(screen.getByTestId('thought-accordion'));
		expect(sidecar).not.toContainElement(screen.getByTestId('hitl-approve-btn'));
		expect(screen.getByTestId('canvas-thought-hitl')).toContainElement(
			screen.getByTestId('hitl-approve-btn')
		);

		const input = screen.getByTestId('copilot-query-input');
		await fireEvent.input(input, { target: { value: '/order' } });
		expect(screen.getByTestId('copilot-slash-menu')).toBeInTheDocument();
		expect(screen.getByTestId('slash-option-order-investigation')).toBeInTheDocument();

		await fireEvent.click(screen.getByTestId('slash-option-order-investigation'));
		const transcript = await screen.findByTestId('copilot-chat-transcript');
		await waitFor(() => {
			expect(transcript).toHaveTextContent('Carrier scan stalled in Cajamar.');
		});
		expect(mockFetchFn).toHaveBeenCalledWith(
			'/v1/chat/messages',
			expect.objectContaining({ method: 'POST' })
		);
		const init = mockFetchFn.mock.calls[0]?.[1] as RequestInit;
		const body = JSON.parse(String(init.body)) as {
			order_context?: { proposedCreditBrl?: number };
		};
		expect(body.order_context?.proposedCreditBrl).toBeGreaterThan(0);
	});

	it('shows a clear in-progress Copilot working indicator while a skill turn is in flight', async () => {
		let resolveFetch!: (value: Response) => void;
		const pendingResponse = new Promise<Response>((resolve) => {
			resolveFetch = resolve;
		});
		const mockFetch = vi.fn(() => pendingResponse) as unknown as typeof fetch;

		render(InvestigationScreen, { props: { sessionStore, store, fetcher: mockFetch } });

		const input = screen.getByTestId('copilot-query-input');
		await fireEvent.input(input, { target: { value: '/courtesy' } });
		await fireEvent.click(screen.getByTestId('slash-option-courtesy-credit'));

		const working = await screen.findByTestId('copilot-working-indicator');
		expect(working).toHaveTextContent('/courtesy-credit');
		expect(screen.getByTestId('copilot-working-label')).toHaveTextContent('Working on');
		expect(screen.getByTestId('copilot-stop-btn')).toBeInTheDocument();
		expect(screen.getByTestId('copilot-query-input')).toBeDisabled();
		expect(screen.getByTestId('copilot-chat-scroll')).toHaveAttribute('aria-busy', 'true');

		resolveFetch(
			new Response(
				JSON.stringify({
					order_id: 'OL-94821-SP',
					reply: 'Courtesy credit R$ 29,80 is ready — click Approve on the canvas before money moves.',
					skill_used: 'courtesy-credit',
					mode: 'llm',
					latency_ms: 42,
					thought_steps: [],
					tool_calls: []
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		await waitFor(() => {
			expect(screen.queryByTestId('copilot-working-indicator')).not.toBeInTheDocument();
			expect(screen.getByTestId('copilot-chat-transcript')).toHaveTextContent(
				'Courtesy credit R$ 29,80'
			);
		});
		expect(screen.getByTestId('copilot-send-btn')).toBeInTheDocument();
	});

	it('Stop clears the working indicator and returns a Stopped assistant turn', async () => {
		// Never-resolving fetch simulates a hung /carrier-escalation turn (proxy/LLM stall).
		const pendingResponse = new Promise<Response>(() => {});
		const mockFetch = vi.fn(() => pendingResponse) as unknown as typeof fetch;
		const copilot = createCopilotStore();

		render(InvestigationScreen, {
			props: { sessionStore, store, copilot, fetcher: mockFetch }
		});

		const input = screen.getByTestId('copilot-query-input');
		await fireEvent.input(input, { target: { value: '/carrier' } });
		await fireEvent.click(screen.getByTestId('slash-option-carrier-escalation'));

		const working = await screen.findByTestId('copilot-working-indicator');
		expect(working).toHaveTextContent('/carrier-escalation');
		expect(screen.getByTestId('copilot-stop-btn')).toBeInTheDocument();
		expect(screen.getByTestId('copilot-query-input')).toBeDisabled();

		await fireEvent.click(screen.getByTestId('copilot-stop-btn'));

		await waitFor(() => {
			expect(screen.queryByTestId('copilot-working-indicator')).not.toBeInTheDocument();
			expect(screen.getByTestId('copilot-chat-transcript')).toHaveTextContent(
				COPILOT_STOPPED_REPLY
			);
			expect(screen.getByTestId('copilot-send-btn')).toBeInTheDocument();
		});
		expect(screen.getByTestId('copilot-query-input')).not.toBeDisabled();
		expect(screen.getByTestId('copilot-chat-scroll')).toHaveAttribute('aria-busy', 'false');
	});
});
