<script lang="ts">
	import HitlProposalCard from '$lib/components/HitlProposalCard.svelte';
	import ThoughtAccordion from '$lib/components/ThoughtAccordion.svelte';
	import { copilotStore, createCopilotStore } from '$lib/stores/copilot.svelte';
	import { computeOrderFinancials } from '$lib/api/orders';
	import {
		SESSION_EXPIRED_NOTICE,
		authReturn
	} from '$lib/stores/auth-return.svelte';
	import {
		createInvestigationStore,
		formatBrl,
		investigationStore
	} from '$lib/stores/investigation.svelte';
	import { session } from '$lib/stores/session.svelte';

	interface InvestigationScreenProps {
		sessionStore?: typeof session;
		store?: ReturnType<typeof createInvestigationStore>;
		copilot?: ReturnType<typeof createCopilotStore>;
		fetcher?: typeof fetch;
	}

	let {
		sessionStore = session,
		store = investigationStore,
		copilot = copilotStore,
		fetcher
	}: InvestigationScreenProps = $props();

	const activeOrder = $derived(store.activeOrder);
	let queryInput = $state<string>('');

	const orderFinancials = $derived.by(() => {
		if (!activeOrder) {
			return { goodsSubtotalBrl: 0, freightTotalBrl: 0, orderTotalBrl: 0 };
		}
		const fromItems = computeOrderFinancials(activeOrder.items ?? []);
		return {
			goodsSubtotalBrl:
				typeof activeOrder.goodsSubtotalBrl === 'number'
					? activeOrder.goodsSubtotalBrl
					: fromItems.goodsSubtotalBrl,
			freightTotalBrl:
				typeof activeOrder.freightTotalBrl === 'number'
					? activeOrder.freightTotalBrl
					: fromItems.freightTotalBrl,
			orderTotalBrl:
				typeof activeOrder.orderTotalBrl === 'number'
					? activeOrder.orderTotalBrl
					: fromItems.orderTotalBrl
		};
	});

	const activeMessages = $derived(activeOrder ? copilot.messagesFor(activeOrder.orderId) : []);
	const pendingSkillLabel = $derived.by(() => {
		if (!copilot.isSubmitting || activeMessages.length === 0) return null;
		const last = activeMessages[activeMessages.length - 1];
		if (last.role !== 'user') return null;
		return last.skillUsed ? `/${last.skillUsed}` : null;
	});
	const combinedThoughts = $derived(
		activeOrder
			? [...activeOrder.thoughts, ...copilot.extraThoughtsFor(activeOrder.orderId)]
			: []
	);
	const combinedToolCalls = $derived(
		activeOrder
			? [...activeOrder.toolCalls, ...copilot.extraToolCallsFor(activeOrder.orderId)]
			: []
	);
	const slashSuggestions = $derived.by(() => {
		const trimmed = queryInput.trimStart();
		if (!trimmed.startsWith('/')) return [];
		const token = trimmed.slice(1).split(/\s+/)[0].toLowerCase();
		return copilot.skills.filter((s) => s.name.toLowerCase().includes(token));
	});

	async function handleQuerySubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!activeOrder || !queryInput.trim() || copilot.isSubmitting) return;
		const text = queryInput.trim();
		queryInput = '';
		await copilot.submitQuery(activeOrder, text, sessionStore.token, { fetcher });
	}

	async function handleRunSkill(skillName: string, slashCommand: string) {
		if (!activeOrder || copilot.isSubmitting) return;
		queryInput = '';
		await copilot.submitQuery(
			activeOrder,
			`${slashCommand} analyze order ${activeOrder.orderId}`,
			sessionStore.token,
			{ skill: skillName, fetcher }
		);
	}

	function handleSelectOrder(orderId: string) {
		copilot.abort();
		store.selectOrder(orderId);
	}

	function handleUnauthorizedApprove(orderId: string) {
		authReturn.setPending({
			path: '/investigation',
			orderId,
			action: 'hitl-approve',
			notice: SESSION_EXPIRED_NOTICE
		});
		sessionStore.logout();
	}

	async function handleApprove(amountBrl: number): Promise<boolean> {
		if (!activeOrder) return false;
		return store.approveProposal(sessionStore.token, fetcher, {
			amountBrl,
			onUnauthorized: handleUnauthorizedApprove
		});
	}

	function formatShortDate(iso?: string | null): string {
		if (!iso) return 'Pending';
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
	}
</script>

<div
	data-testid="screen-investigation"
	class="relative flex flex-1 flex-col divide-y divide-zinc-800 bg-[#09090b] text-zinc-100 lg:flex-row lg:divide-x lg:divide-y-0"
>
	<!-- Left Column: 240px Queues & Workspaces -->
	<aside
		data-testid="investigation-left-queue"
		aria-label="Queues and Workspaces"
		class="w-full shrink-0 bg-zinc-950/70 p-3.5 lg:w-[240px]"
	>
		<div class="flex items-center justify-between border-b border-zinc-800 pb-2.5">
			<h2 class="font-mono text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
				Queues &amp; Workspaces
			</h2>
			<div class="flex items-center gap-1.5">
				<span
					data-testid="orders-source-badge"
					class="rounded px-1.5 py-0.5 font-mono text-[10px] {store.dataSource === 'tidb'
						? 'bg-emerald-500/20 text-emerald-300'
						: 'bg-zinc-800 text-zinc-400'}"
				>
					{store.dataSource === 'tidb' ? 'TiDB' : 'Seed'}
				</span>
				<span class="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
					{store.orders.length}
				</span>
			</div>
		</div>

		<div class="mt-2.5 flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-zinc-900/50 px-2.5 py-2">
			<div class="min-w-0">
				<p class="font-mono text-[10px] text-zinc-500 uppercase">Active Workspace</p>
				<p class="mt-0.5 truncate text-xs font-medium text-zinc-200">
					SLA Recovery · {sessionStore.tenant ?? 'SP-01'}
				</p>
			</div>
			<button
				type="button"
				data-testid="sync-live-orders-btn"
				disabled={store.isSyncing}
				onclick={() => store.loadLiveOrders(sessionStore.token, fetcher)}
				class="shrink-0 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-300 transition hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50"
			>
				{store.isSyncing ? 'Syncing…' : 'Sync TiDB'}
			</button>
		</div>

		<ul class="mt-3 space-y-1.5" aria-label="Order queue">
			{#each store.orders as order (order.orderId)}
				{@const isSelected = activeOrder?.orderId === order.orderId}
				<li>
					<button
						type="button"
						data-testid="queue-order-{order.orderId}"
						aria-current={isSelected ? 'true' : undefined}
						onclick={() => handleSelectOrder(order.orderId)}
						class="w-full rounded-lg border px-2.5 py-2 text-left transition {isSelected
							? 'border-amber-500/50 bg-zinc-900 text-zinc-50'
							: 'border-zinc-800/80 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'}"
					>
						<div class="flex items-center justify-between gap-1">
							<span class="font-mono text-[11px] font-semibold text-zinc-200">
								{order.orderId}
							</span>
							<span
								class="h-1.5 w-1.5 rounded-full {order.slaStatus === 'BREACHED'
									? 'bg-red-400'
									: order.slaStatus === 'ON_TRACK'
										? 'bg-emerald-400'
										: 'bg-amber-400'}"
							></span>
						</div>
						<p class="mt-1 truncate text-xs text-zinc-300">{order.customerName}</p>
						<p class="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
							{order.slaBadgeText}
						</p>
					</button>
				</li>
			{:else}
				<li
					data-testid="investigation-empty-queue"
					class="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-center text-xs text-zinc-500"
				>
					No orders in queue.
				</li>
			{/each}
		</ul>
	</aside>

	<!-- Middle Column: flex-1 Investigation Canvas -->
	<section
		data-testid="investigation-middle-canvas"
		aria-label="Order Investigation Canvas"
		class="min-w-0 flex-1 overflow-y-auto p-5"
	>
		{#if activeOrder}
			<header class="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-4">
				<div>
					<div class="flex flex-wrap items-center gap-2.5">
						<h1 class="font-mono text-lg font-semibold text-zinc-50">
							Order #{activeOrder.orderId}
						</h1>
						<span
							data-testid="sla-status-badge"
							class="rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold {activeOrder.slaStatus ===
							'BREACHED'
								? 'border-red-500/40 bg-red-500/15 text-red-300'
								: activeOrder.slaStatus === 'ON_TRACK'
									? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
									: 'border-amber-500/40 bg-amber-500/15 text-amber-300'}"
						>
							{activeOrder.slaBadgeText}
						</span>
					</div>
					<p class="mt-1 text-xs text-zinc-400">
						{activeOrder.carrier} · {activeOrder.route}
						{#if activeOrder.orderStatus}
							· <span class="font-mono text-zinc-300">status: {activeOrder.orderStatus}</span>
						{/if}
					</p>
					{#if activeOrder.customerUniqueId || activeOrder.customerZipCodePrefix}
						<p data-testid="olist-customer-geo" class="mt-0.5 font-mono text-[10px] text-zinc-500">
							{#if activeOrder.customerUniqueId}uid: {activeOrder.customerUniqueId}{/if}
							{#if activeOrder.customerZipCodePrefix} · CEP {activeOrder.customerZipCodePrefix}{/if}
							{#if activeOrder.customerCity && activeOrder.customerState} · {activeOrder.customerCity}/{activeOrder.customerState}{/if}
						</p>
					{/if}
				</div>

				<div
					data-testid="customer-ltv-card"
					class="rounded-lg border border-zinc-800 bg-zinc-900/80 px-3.5 py-2 text-right"
				>
					<p class="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">Customer LTV</p>
					<p class="mt-0.5 font-mono text-base font-semibold text-emerald-300">
						{formatBrl(activeOrder.customerLtvBrl)}
					</p>
					<p class="text-[11px] text-zinc-400">
						{activeOrder.customerName} · {activeOrder.customerTier}
					</p>
				</div>
			</header>

			<!-- Olist 5-Milestone Delivery Lifecycle (olist_orders) -->
			{#if activeOrder.lifecycle}
				<div class="mt-5" data-testid="olist-lifecycle-timeline">
					<h2 class="font-mono text-xs font-semibold tracking-wider text-zinc-400 uppercase">
						Olist Order Lifecycle (5 Timestamps)
					</h2>
					<dl class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
						<div class="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
							<dt class="font-mono text-[10px] text-zinc-500 uppercase">Purchased</dt>
							<dd class="mt-0.5 font-mono text-[11px] text-zinc-200">
								{formatShortDate(activeOrder.lifecycle.purchaseTimestamp)}
							</dd>
						</div>
						<div class="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
							<dt class="font-mono text-[10px] text-zinc-500 uppercase">Approved</dt>
							<dd class="mt-0.5 font-mono text-[11px] text-zinc-200">
								{formatShortDate(activeOrder.lifecycle.approvedAt)}
							</dd>
						</div>
						<div class="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
							<dt class="font-mono text-[10px] text-zinc-500 uppercase">Carrier</dt>
							<dd class="mt-0.5 font-mono text-[11px] text-zinc-200">
								{formatShortDate(activeOrder.lifecycle.deliveredCarrierDate)}
							</dd>
						</div>
						<div class="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
							<dt class="font-mono text-[10px] text-zinc-500 uppercase">Delivered</dt>
							<dd class="mt-0.5 font-mono text-[11px] {activeOrder.lifecycle.deliveredCustomerDate ? 'text-emerald-300' : 'text-amber-300'}">
								{formatShortDate(activeOrder.lifecycle.deliveredCustomerDate)}
							</dd>
						</div>
						<div class="rounded-lg border border-zinc-800 bg-zinc-900/50 px-2.5 py-2">
							<dt class="font-mono text-[10px] text-zinc-500 uppercase">Estimated SLA</dt>
							<dd class="mt-0.5 font-mono text-[11px] text-zinc-200">
								{formatShortDate(activeOrder.lifecycle.estimatedDeliveryDate)}
							</dd>
						</div>
					</dl>
				</div>
			{/if}

			<!-- Itemized Goods (olist_order_items + olist_products + olist_sellers + olist_category_translation) -->
			<div class="mt-5">
				<h2 class="font-mono text-xs font-semibold tracking-wider text-zinc-400 uppercase">
					Itemized Goods
				</h2>
				<div
					data-testid="itemized-goods-list"
					class="mt-2 overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-900/50"
				>
					<table class="w-full text-left text-xs">
						<thead class="border-b border-zinc-800 bg-zinc-950/70 font-mono text-[10px] text-zinc-400 uppercase">
							<tr>
								<th scope="col" class="px-3 py-2">SKU / Product</th>
								<th scope="col" class="px-3 py-2">Item</th>
								<th scope="col" class="px-3 py-2">Category</th>
								<th scope="col" class="px-3 py-2">Seller</th>
								<th scope="col" class="px-3 py-2 text-right">Qty</th>
								<th scope="col" class="px-3 py-2 text-right">Price / Freight</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-zinc-800/80">
							{#each activeOrder.items as item, index (`${item.sku}-${index}`)}
								<tr class="text-zinc-200">
									<td class="px-3 py-2.5 font-mono text-[11px] text-zinc-400">
										<div>{item.sku}</div>
										{#if item.productId}
											<div class="text-[10px] text-zinc-500">{item.productId.slice(0, 14)}</div>
										{/if}
									</td>
									<td class="px-3 py-2.5 font-medium text-zinc-100">{item.name}</td>
									<td class="px-3 py-2.5 text-zinc-400">
										<div>{item.categoryEnglish ?? item.category}</div>
										{#if item.categoryEnglish && item.category !== item.categoryEnglish}
											<div class="font-mono text-[10px] text-zinc-500">{item.category}</div>
										{/if}
									</td>
									<td class="px-3 py-2.5 font-mono text-[11px] text-zinc-400">
										{#if item.sellerCity && item.sellerState}
											<div>{item.sellerCity}/{item.sellerState}</div>
										{/if}
										{#if item.sellerId}
											<div class="text-[10px] text-zinc-500">{item.sellerId.slice(0, 12)}</div>
										{:else}
											<span>—</span>
										{/if}
									</td>
									<td class="px-3 py-2.5 text-right font-mono">{item.quantity}</td>
									<td class="px-3 py-2.5 text-right font-mono text-zinc-200">
										<div>{formatBrl(item.unitPriceBrl)}</div>
										{#if typeof item.freightValueBrl === 'number'}
											<div class="text-[10px] text-zinc-500">
												+{formatBrl(item.freightValueBrl)} freight
											</div>
										{/if}
									</td>
								</tr>
							{:else}
								<tr>
									<td colspan="6" class="px-3 py-4 text-center text-xs text-zinc-500">
										No itemized goods recorded.
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- Order Total: merchandise + freight grand total (reconciles with payment legs) -->
				<div
					data-testid="order-total-card"
					class="mt-2 rounded-lg border border-zinc-700 bg-zinc-950/80 px-3.5 py-3"
				>
					<div class="flex flex-wrap items-end justify-between gap-3">
						<div>
							<p class="font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
								Order Total
							</p>
							<p
								data-testid="order-total-value"
								class="mt-1 font-mono text-lg font-semibold text-emerald-300"
							>
								{formatBrl(orderFinancials.orderTotalBrl)}
							</p>
						</div>
						<dl class="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-zinc-400">
							<div class="flex items-baseline gap-1.5">
								<dt>Merchandise</dt>
								<dd data-testid="order-goods-subtotal" class="text-zinc-200">
									{formatBrl(orderFinancials.goodsSubtotalBrl)}
								</dd>
							</div>
							<div class="flex items-baseline gap-1.5">
								<dt>Freight</dt>
								<dd data-testid="order-freight-total" class="text-zinc-200">
									{formatBrl(orderFinancials.freightTotalBrl)}
								</dd>
							</div>
						</dl>
					</div>
				</div>
			</div>

			{#if typeof activeOrder.courtesyCreditBrl === 'number' && activeOrder.courtesyCreditBrl > 0}
				<div class="mt-4" data-testid="order-courtesy-credit-badge">
					<span class="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
						Courtesy Credit Issued: {formatBrl(activeOrder.courtesyCreditBrl)}
					</span>
				</div>
			{/if}

			<!-- Payment Legs (olist_order_payments) -->
			{#if activeOrder.payments && activeOrder.payments.length > 0}
				<div class="mt-5" data-testid="order-payments-card">
					<div class="flex items-center justify-between gap-2">
						<h2 class="font-mono text-xs font-semibold tracking-wider text-zinc-400 uppercase">
							Payment Legs (olist_order_payments)
						</h2>
					</div>
					<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
						{#each activeOrder.payments as payment (payment.paymentSequential)}
							<div
								data-testid="payment-leg-{payment.paymentSequential}"
								class="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 font-mono text-xs"
							>
								<div>
									<span class="text-zinc-500">#{payment.paymentSequential}</span>
									<span class="ml-1.5 text-zinc-200">{payment.paymentType}</span>
									<span class="ml-1.5 text-[10px] text-zinc-500">
										({payment.paymentInstallments}x)
									</span>
								</div>
								<span class="font-semibold text-emerald-300">
									{formatBrl(payment.paymentValueBrl)}
								</span>
							</div>
						{/each}
					</div>
				</div>
			{/if}

			<!-- Customer Review with 1-Click Translation Toggle (olist_order_reviews) -->
			<div class="mt-5">
				<div class="flex items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<h2 class="font-mono text-xs font-semibold tracking-wider text-zinc-400 uppercase">
							Customer Review
						</h2>
						<span
							aria-label={`Customer rating ${activeOrder.reviewRating} out of 5 stars, ${store.showTranslation ? 'English translation' : 'Original Portuguese'}`}
							class="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
						>
							{activeOrder.reviewRating}/5 <span aria-hidden="true">★</span> · {store.showTranslation
								? 'EN'
								: 'PT-BR'}
						</span>
						{#if activeOrder.reviewMeta?.reviewId}
							<span class="font-mono text-[10px] text-zinc-500">
								{activeOrder.reviewMeta.reviewId.slice(0, 12)}
							</span>
						{/if}
					</div>

					<button
						type="button"
						data-testid="translation-toggle-btn"
						aria-pressed={store.showTranslation}
						onclick={() => store.toggleTranslation()}
						class="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800"
					>
						{store.showTranslation ? 'Show Original (PT-BR)' : 'Translate to English'}
					</button>
				</div>

				<blockquote
					data-testid="customer-review-text"
					class="mt-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3.5 text-sm leading-relaxed text-zinc-200"
				>
					{#if activeOrder.reviewMeta?.title}
						<p class="mb-1 font-mono text-xs font-semibold text-zinc-300">
							{activeOrder.reviewMeta.title}
						</p>
					{/if}
					{store.showTranslation ? activeOrder.reviewTranslatedEn : activeOrder.reviewOriginalPt}
				</blockquote>
			</div>

			<!-- Thought Process + HITL on the content pane (not in the chat sidecar) -->
			<div data-testid="canvas-thought-hitl" class="mt-5 space-y-3.5">
				<ThoughtAccordion thoughts={combinedThoughts} toolCalls={combinedToolCalls} />
				<HitlProposalCard
					proposal={activeOrder.proposal}
					status={store.proposalStatus}
					errorMessage={store.proposalError}
					alreadyIssuedBrl={activeOrder.courtesyCreditBrl ?? 0}
					onApprove={handleApprove}
					onDismiss={() => store.dismissProposal()}
					onClearError={() => store.clearProposalError()}
				/>
			</div>
		{:else}
			<div
				data-testid="investigation-empty-canvas"
				class="flex h-full flex-col items-center justify-center py-16 text-center"
			>
				<h1 class="font-mono text-lg font-semibold text-zinc-200">No active order selected</h1>
				<p class="mt-1 text-xs text-zinc-500">
					Select an order from the queue to inspect SLA telemetry and copilot proposals.
				</p>
			</div>
		{/if}
	</section>

	<!-- Right Column: 420px CX Copilot Sidecar (chat only; Thought/HITL on canvas) -->
	<aside
		data-testid="investigation-right-copilot"
		aria-label="CX Copilot Sidecar"
		class="flex min-h-[28rem] w-full shrink-0 flex-col bg-zinc-950/70 lg:min-h-0 lg:w-[420px]"
	>
		<div class="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
			<div class="flex items-center gap-2">
				<span class="inline-flex h-2 w-2 rounded-full bg-purple-400"></span>
				<h2 class="font-mono text-xs font-semibold tracking-wider text-zinc-200 uppercase">
					CX Copilot Sidecar
				</h2>
			</div>
			<span class="font-mono text-[10px] text-zinc-500">Chat</span>
		</div>

		{#if activeOrder}
			<div class="flex min-h-0 flex-1 flex-col gap-3 px-4 pt-3">
				<div class="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-xs leading-relaxed text-zinc-300">
					{activeOrder.copilotSummary}
				</div>

				<!-- Scrollable transcript; grows so the composer can stick to the bottom -->
				<div
					data-testid="copilot-chat-scroll"
					class="min-h-0 flex-1 overflow-y-auto"
					aria-busy={copilot.isSubmitting}
				>
					{#if activeMessages.length > 0 || copilot.isSubmitting}
						<div
							data-testid="copilot-chat-transcript"
							aria-live="polite"
							class="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5"
						>
							{#each activeMessages as msg (msg.id)}
								<div
									data-testid="copilot-msg-{msg.role}"
									class="rounded-md px-2.5 py-2 text-xs leading-relaxed {msg.role === 'user'
										? 'ml-4 border border-zinc-700/80 bg-zinc-900 text-zinc-100'
										: 'mr-2 border border-purple-500/25 bg-purple-950/20 text-zinc-200'}"
								>
									<div class="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-500">
										<span class="uppercase">{msg.role === 'user' ? 'Operator' : 'Copilot'}</span>
										<div class="flex items-center gap-1.5">
											{#if msg.skillUsed}
												<span class="rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-300">
													/{msg.skillUsed}
												</span>
											{/if}
											{#if typeof msg.latencyMs === 'number'}
												<span>{msg.latencyMs}ms</span>
											{/if}
										</div>
									</div>
									<p>{msg.content}</p>
								</div>
							{/each}

							{#if copilot.isSubmitting}
								<div
									data-testid="copilot-working-indicator"
									role="status"
									aria-live="polite"
									class="mr-2 rounded-md border border-purple-500/30 bg-purple-950/30 px-2.5 py-2 text-xs text-zinc-200"
								>
									<div class="mb-1 flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-500">
										<span class="uppercase">Copilot</span>
										{#if pendingSkillLabel}
											<span class="rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-300">
												{pendingSkillLabel}
											</span>
										{/if}
									</div>
									<p class="flex items-center gap-2 text-zinc-300">
										<span
											aria-hidden="true"
											class="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-purple-400"
										></span>
										<span data-testid="copilot-working-label">
											{#if pendingSkillLabel}
												Working on {pendingSkillLabel}… You can Stop if this hangs.
											{:else}
												Copilot is working… You can Stop if this hangs.
											{/if}
										</span>
									</p>
								</div>
							{/if}
						</div>
					{/if}
				</div>

				{#if copilot.errorMessage}
					<div
						role="alert"
						data-testid="copilot-query-error"
						class="rounded-md border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200"
					>
						{copilot.errorMessage}
					</div>
				{/if}
			</div>

			<!-- Sticky bottom: slash menu (only after `/`) + query box -->
			<div
				data-testid="copilot-sticky-composer"
				class="sticky bottom-0 mt-auto border-t border-zinc-800 bg-zinc-950/95 px-4 py-3 backdrop-blur"
			>
				{#if slashSuggestions.length > 0}
					<ul
						data-testid="copilot-slash-menu"
						aria-label="Available Copilot Skills"
						class="mb-1.5 divide-y divide-zinc-800 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl"
					>
						{#each slashSuggestions as suggestion (suggestion.name)}
							<li>
								<button
									type="button"
									data-testid="slash-option-{suggestion.name}"
									onclick={() => handleRunSkill(suggestion.name, suggestion.slashCommand)}
									class="w-full px-2.5 py-2 text-left transition hover:bg-zinc-800"
								>
									<p class="font-mono text-[11px] font-semibold text-purple-300">
										{suggestion.slashCommand}
									</p>
									<p class="mt-0.5 truncate text-[10px] text-zinc-400">
										{suggestion.description}
									</p>
								</button>
							</li>
						{/each}
					</ul>
				{/if}

				<form
					data-testid="copilot-query-form"
					onsubmit={handleQuerySubmit}
					class="flex items-center gap-1.5"
				>
					<input
						type="text"
						data-testid="copilot-query-input"
						bind:value={queryInput}
						disabled={copilot.isSubmitting}
						placeholder="Ask Copilot or type /skill..."
						aria-label="Ask Copilot or invoke a skill"
						class="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-purple-500 focus:outline-none disabled:opacity-60"
					/>
					{#if copilot.isSubmitting}
						<button
							type="button"
							data-testid="copilot-stop-btn"
							onclick={() => copilot.abort()}
							aria-label="Stop Copilot response"
							class="shrink-0 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 font-mono text-[11px] font-semibold text-red-200 transition hover:bg-red-500/25"
						>
							Stop
						</button>
					{:else}
						<button
							type="submit"
							data-testid="copilot-send-btn"
							disabled={!queryInput.trim()}
							class="shrink-0 rounded-lg bg-purple-600 px-3 py-2 font-mono text-[11px] font-semibold text-white transition hover:bg-purple-500 disabled:opacity-40"
						>
							Send
						</button>
					{/if}
				</form>
			</div>
		{:else}
			<div
				data-testid="investigation-empty-copilot"
				class="m-4 rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500"
			>
				Select an order to chat with Copilot. Thought Process and HITL proposals appear on the canvas.
			</div>
		{/if}
	</aside>

	<!-- Amber Toast Confirmation -->
	{#if store.toast}
		<div
			role="status"
			aria-live="polite"
			data-testid="amber-toast"
			class="fixed right-5 bottom-5 z-50 flex max-w-md items-start gap-3 rounded-xl border border-amber-500/50 bg-amber-950/95 px-4 py-3 text-amber-100 shadow-2xl"
		>
			<span class="mt-1 inline-flex h-2 w-2 shrink-0 rounded-full bg-amber-400"></span>
			<div class="min-w-0 flex-1">
				<p class="text-xs font-semibold text-amber-200">{store.toast.title}</p>
				<p class="mt-0.5 text-[11px] text-amber-100/80">{store.toast.detail}</p>
			</div>
			<button
				type="button"
				data-testid="toast-dismiss-btn"
				aria-label="Dismiss notification"
				onclick={() => store.dismissToast()}
				class="rounded px-1.5 py-0.5 text-xs text-amber-300 hover:bg-amber-900/60"
			>
				✕
			</button>
		</div>
	{/if}
</div>
