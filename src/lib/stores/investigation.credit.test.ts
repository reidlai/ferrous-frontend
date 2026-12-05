import { describe, expect, it, vi } from 'vitest';
import {
	MAX_COURTESY_CREDIT_BRL,
	createInvestigationStore,
	formatBrl,
	formatCapExhaustedError,
	formatCumulativeCreditCapError,
	formatOperatorFacingCreditError,
	parseAlreadyIssuedBrlFromCreditError,
	remainingCourtesyCreditBrl
} from './investigation.svelte';

describe('courtesy credit BRL helpers', () => {
	it('exposes the AD-17 ceiling as R$ 20,00', () => {
		expect(MAX_COURTESY_CREDIT_BRL).toBe(20);
		expect(formatBrl(MAX_COURTESY_CREDIT_BRL)).toBe('R$ 20,00');
		expect(formatBrl(29.8)).toBe('R$ 29,80');
	});

	it('rewrites cent/$ cap errors into operator-facing BRL', () => {
		const raw =
			'Courtesy credit of 2980 cents exceeds maximum allowed limit of 2000 cents ($20.00)';
		const rewritten = formatOperatorFacingCreditError(raw);
		expect(rewritten).toContain('R$ 29,80');
		expect(rewritten).toContain('R$ 20,00');
		expect(rewritten).not.toContain('cents');
		expect(rewritten).not.toContain('$20.00');
	});

	it('explains cumulative AD-17 refusals (request vs already issued)', () => {
		expect(remainingCourtesyCreditBrl(20)).toBe(0);
		expect(remainingCourtesyCreditBrl(10)).toBe(10);
		const msg = formatCumulativeCreditCapError(10, 15);
		expect(msg).toContain('R$ 10,00');
		expect(msg).toContain('R$ 25,00');
		expect(msg).toContain('already issued R$ 15,00');
		expect(msg).toContain('Reduce the amount');
	});

	it('uses exhausted copy when already issued consumes the full AD-17 cap', () => {
		const msg = formatCumulativeCreditCapError(10, 20);
		expect(msg).toContain('AD-17 cap already reached');
		expect(msg).toContain('already issued R$ 20,00');
		expect(msg).not.toContain('Reduce the amount');
	});

	it('parses already-issued BRL from cumulative AD-17 error detail', () => {
		const msg =
			'Approving R$ 10,00 would bring cumulative courtesy credit to R$ 30,00 (already issued R$ 20,00), exceeding the AD-17 maximum of R$ 20,00. Reduce the amount and try again.';
		expect(parseAlreadyIssuedBrlFromCreditError(msg)).toBe(20);
		expect(parseAlreadyIssuedBrlFromCreditError('no issued amount here')).toBeNull();
		expect(formatCapExhaustedError(20)).toContain('already issued R$ 20,00');
	});
});

describe('approveProposal hydrates issued courtesy from AD-17 error', () => {
	it('updates courtesyCreditBrl when API reports already issued above the read model', async () => {
		const store = createInvestigationStore();
		const orderId = store.activeOrderId;
		expect(store.activeOrder?.courtesyCreditBrl ?? 0).toBe(0);

		const mockFetch = vi.fn(async () =>
			new Response(
				JSON.stringify({
					detail:
						'Approving R$ 10,00 would bring cumulative courtesy credit to R$ 30,00 (already issued R$ 20,00), exceeding the AD-17 maximum of R$ 20,00. Reduce the amount and try again.',
					code: 'CourtesyCreditExceeded'
				}),
				{ status: 400, headers: { 'Content-Type': 'application/json' } }
			)
		) as unknown as typeof fetch;

		const ok = await store.approveProposal('test-token', mockFetch, { amountBrl: 10 });
		expect(ok).toBe(false);
		expect(store.proposalError).toContain('already issued R$ 20,00');
		expect(store.orders.find((o) => o.orderId === orderId)?.courtesyCreditBrl).toBe(20);
	});
});
