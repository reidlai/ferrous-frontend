import type { WorkspacePath } from '$lib/stores/workspace.svelte';

export type AuthReturnAction = 'hitl-approve';

export interface AuthReturnPoint {
	path: WorkspacePath;
	orderId: string | null;
	action: AuthReturnAction | null;
	notice: string | null;
}

export const SESSION_EXPIRED_NOTICE =
	'Your session expired. Sign in again to continue with the courtesy credit approval.';

export function createAuthReturnStore() {
	let pending = $state<AuthReturnPoint | null>(null);

	return {
		get pending() {
			return pending;
		},
		get notice() {
			return pending?.notice ?? null;
		},

		setPending(point: AuthReturnPoint) {
			pending = point;
		},

		consume(): AuthReturnPoint | null {
			const current = pending;
			pending = null;
			return current;
		},

		clear() {
			pending = null;
		}
	};
}

export const authReturn = createAuthReturnStore();
