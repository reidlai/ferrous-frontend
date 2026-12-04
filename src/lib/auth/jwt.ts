/** Returns true when `token` is a JWT whose `exp` is at/before now (with optional early skew). */
export function isJwtExpired(
	token: string,
	nowMs: number = Date.now(),
	skewSeconds: number = 30
): boolean {
	const trimmed = token.trim();
	const parts = trimmed.split('.');
	if (parts.length < 2 || !parts[1]) {
		return false;
	}

	try {
		const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
		const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
		const json = atob(normalized + pad);
		const payload = JSON.parse(json) as { exp?: unknown };
		if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
			return false;
		}
		return payload.exp * 1000 <= nowMs + skewSeconds * 1000;
	} catch {
		return false;
	}
}
