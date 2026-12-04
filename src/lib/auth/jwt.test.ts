import { describe, expect, it } from 'vitest';
import { isJwtExpired } from './jwt';

function makeJwt(payload: Record<string, unknown>): string {
	const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	const body = btoa(JSON.stringify(payload))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
	return `${header}.${body}.sig`;
}

describe('isJwtExpired', () => {
	it('returns false for opaque non-JWT tokens', () => {
		expect(isJwtExpired('jwt-test-token')).toBe(false);
		expect(isJwtExpired('')).toBe(false);
	});

	it('returns true when exp is in the past', () => {
		const token = makeJwt({ exp: Math.floor(Date.now() / 1000) - 120 });
		expect(isJwtExpired(token)).toBe(true);
	});

	it('returns false when exp is comfortably in the future', () => {
		const token = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
		expect(isJwtExpired(token)).toBe(false);
	});
});
