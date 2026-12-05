<script lang="ts">
	import type { CreditProposal } from '$lib/api/orders';
	import {
		MAX_COURTESY_CREDIT_BRL,
		formatBrl,
		formatCapExhaustedError,
		formatCumulativeCreditCapError,
		remainingCourtesyCreditBrl,
		type ProposalStatus
	} from '$lib/stores/investigation.svelte';

	interface HitlProposalCardProps {
		proposal: CreditProposal;
		status: ProposalStatus;
		errorMessage: string | null;
		/** Already-issued cumulative courtesy credit for this order (AD-17). */
		alreadyIssuedBrl?: number;
		onApprove: (amountBrl: number) => boolean | Promise<boolean>;
		onDismiss: () => void;
		onClearError?: () => void;
	}

	let {
		proposal,
		status,
		errorMessage,
		alreadyIssuedBrl = 0,
		onApprove,
		onDismiss,
		onClearError
	}: HitlProposalCardProps = $props();

	const isSubmitting = $derived(status === 'submitting');
	const isResolved = $derived(status === 'approved' || status === 'dismissed');

	const issuedFromProp = $derived(
		Number.isFinite(alreadyIssuedBrl) && alreadyIssuedBrl > 0 ? alreadyIssuedBrl : 0
	);
	/** Prefer order prop; fall back to parsing cumulative error so Issued/Remaining appear immediately. */
	const issuedFromError = $derived.by(() => {
		if (!errorMessage) return 0;
		const match = errorMessage.match(/already issued R\$\s*([\d.]+),(\d{2})/i);
		if (!match) return 0;
		const whole = match[1].replace(/\./g, '');
		const value = Number(`${whole}.${match[2]}`);
		return Number.isFinite(value) ? value : 0;
	});
	const issuedBrl = $derived(Math.max(issuedFromProp, issuedFromError));
	const remainingBrl = $derived(remainingCourtesyCreditBrl(issuedBrl));

	/** Policy suggestion may exceed remaining AD-17 headroom; approve defaults to the capped value. */
	function defaultApproveAmount(suggested: number, remaining: number): number {
		if (!Number.isFinite(suggested) || suggested <= 0) return 0;
		return Math.min(suggested, remaining);
	}

	let approveAmountBrl = $state(0);
	let committedAmountBrl = $state<number | null>(null);
	let localError = $state<string | null>(null);
	let lastProposalKey = $state('');
	let lastRemainingBrl = $state<number | null>(null);

	$effect(() => {
		// Proposal identity — reset when the policy suggestion changes.
		const key = `${proposal.policyCode}:${proposal.amountBrl}:${proposal.formattedAmount}`;
		if (key !== lastProposalKey) {
			lastProposalKey = key;
			approveAmountBrl = defaultApproveAmount(proposal.amountBrl, remainingBrl);
			committedAmountBrl = null;
			localError = null;
			lastRemainingBrl = remainingBrl;
		}
	});

	$effect(() => {
		// Only clamp when Remaining shrinks (issued hydrate), not when the operator
		// types above remaining — Approve still validates that case.
		if (status === 'approved' || status === 'dismissed') return;
		const previous = lastRemainingBrl;
		lastRemainingBrl = remainingBrl;
		if (previous === null || remainingBrl >= previous) return;
		if (approveAmountBrl > remainingBrl) {
			approveAmountBrl = remainingBrl > 0 ? remainingBrl : 0;
		}
	});

	const displayAmountBrl = $derived(committedAmountBrl ?? approveAmountBrl);
	const formattedApproveAmount = $derived(formatBrl(displayAmountBrl));
	const suggestedExceedsCap = $derived(
		Number.isFinite(proposal.amountBrl) && proposal.amountBrl > remainingBrl
	);
	const hasValidAmount = $derived(Number.isFinite(approveAmountBrl) && approveAmountBrl > 0);
	const capExhausted = $derived(remainingBrl <= 0);
	const displayError = $derived.by(() => {
		const raw = localError ?? errorMessage;
		if (!raw) return null;
		// Cap exhausted: never keep "Reduce the amount and try again" — nothing remains.
		if (capExhausted) return formatCapExhaustedError(issuedBrl);
		return raw;
	});

	function handleAmountInput(event: Event) {
		const raw = (event.currentTarget as HTMLInputElement).value;
		const parsed = Number.parseFloat(raw.replace(',', '.'));
		approveAmountBrl = Number.isFinite(parsed) ? parsed : 0;
		localError = null;
		onClearError?.();
	}

	async function handleApproveClick() {
		if (isSubmitting || isResolved || capExhausted) return;
		if (!Number.isFinite(approveAmountBrl) || approveAmountBrl <= 0) {
			localError = 'Enter a positive courtesy credit amount in BRL.';
			return;
		}
		if (approveAmountBrl > remainingBrl) {
			localError = formatCumulativeCreditCapError(approveAmountBrl, issuedBrl);
			return;
		}
		localError = null;
		const ok = await onApprove(approveAmountBrl);
		if (ok) {
			committedAmountBrl = approveAmountBrl;
		}
	}
</script>

<section
	data-testid="hitl-proposal-card"
	aria-label="Human in the loop credit proposal"
	class="rounded-xl border border-amber-500/35 bg-zinc-900/90 p-3.5 shadow-[0_0_24px_rgba(245,158,11,0.06)]"
>
	<div class="flex items-center justify-between gap-2">
		<div class="flex items-center gap-2">
			<span class="inline-flex h-2 w-2 rounded-full bg-amber-400"></span>
			<span class="font-mono text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
				HITL Action Proposal
			</span>
		</div>
		<span class="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
			{proposal.policyCode}
		</span>
	</div>

	<div class="mt-2.5 flex items-baseline justify-between gap-2">
		<p class="text-xs text-zinc-300">{proposal.reason}</p>
		<span
			data-testid="hitl-suggested-amount"
			class="shrink-0 font-mono text-sm font-semibold text-amber-300"
		>
			{proposal.formattedAmount}
		</span>
	</div>

	{#if !isResolved}
		<div class="mt-3 space-y-1.5">
			<label
				for="hitl-approve-amount"
				class="block font-mono text-[10px] font-semibold tracking-wider text-zinc-400 uppercase"
			>
				Credit to approve
			</label>
			<div class="flex items-center gap-2">
				<span class="font-mono text-xs text-zinc-400">R$</span>
				<input
					id="hitl-approve-amount"
					data-testid="hitl-approve-amount-input"
					type="number"
					inputmode="decimal"
					min="0.01"
					max={remainingBrl > 0 ? remainingBrl : MAX_COURTESY_CREDIT_BRL}
					step="0.01"
					value={approveAmountBrl}
					disabled={isSubmitting || capExhausted}
					oninput={handleAmountInput}
					aria-describedby="hitl-approve-amount-hint"
					class="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
				/>
			</div>
			<p id="hitl-approve-amount-hint" class="text-[10px] text-zinc-500" data-testid="hitl-ad17-hint">
				AD-17 · Issued {formatBrl(issuedBrl)} · Remaining {formatBrl(remainingBrl)} · Cap
				{formatBrl(MAX_COURTESY_CREDIT_BRL)}
				{#if suggestedExceedsCap && remainingBrl > 0}
					· Policy suggested {proposal.formattedAmount} — reduce to remaining.
				{/if}
				{#if capExhausted}
					· Cap already reached; further credits are blocked.
				{/if}
			</p>
		</div>
	{/if}

	{#if displayError}
		<div
			role="alert"
			data-testid="hitl-proposal-error"
			class="mt-3 rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
		>
			{displayError}
		</div>
	{/if}

	{#if status === 'approved'}
		<div
			data-testid="hitl-proposal-approved"
			class="mt-3 flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200"
		>
			<span>Approved · {formattedApproveAmount} Credit Dispatched</span>
			<span class="font-mono text-[10px] text-amber-300/80 uppercase">Committed</span>
		</div>
	{:else if status === 'dismissed'}
		<div
			data-testid="hitl-proposal-dismissed"
			class="mt-3 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-400"
		>
			Proposal dismissed by operator. No credit command dispatched.
		</div>
	{:else}
		<div class="mt-3.5 flex items-center gap-2">
			<button
				type="button"
				data-testid="hitl-approve-btn"
				disabled={isSubmitting || isResolved || !hasValidAmount || capExhausted}
				aria-busy={isSubmitting}
				onclick={handleApproveClick}
				class="flex-1 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 focus:ring-2 focus:ring-amber-400/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
			>
				{isSubmitting
					? `Approving ${formattedApproveAmount}...`
					: `Approve ${formattedApproveAmount} Credit`}
			</button>

			<button
				type="button"
				data-testid="hitl-dismiss-btn"
				disabled={isSubmitting || isResolved}
				onclick={onDismiss}
				class="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100 focus:ring-2 focus:ring-zinc-500/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
			>
				Dismiss
			</button>
		</div>
	{/if}
</section>
