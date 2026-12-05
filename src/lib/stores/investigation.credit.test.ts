import { describe, expect, it } from 'vitest';
import {
	MAX_COURTESY_CREDIT_BRL,
	formatBrl,
	formatCumulativeCreditCapError,
	formatOperatorFacingCreditError,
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
		const msg = formatCumulativeCreditCapError(10, 20);
		expect(msg).toContain('R$ 10,00');
		expect(msg).toContain('R$ 30,00');
		expect(msg).toContain('already issued R$ 20,00');
		expect(msg).toContain('R$ 20,00');
	});
});
