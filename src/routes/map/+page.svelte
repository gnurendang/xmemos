<!--
  Copyright (C) 2026 Xmemos Contributors

  This file is part of Xmemos.

  Xmemos is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  Xmemos is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with Xmemos. If not, see https://www.gnu.org/licenses/.

  SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { Button, Chip } from 'konsta/svelte';
	import { Loader2, MapPin, Navigation, Plus, Search, WifiOff, X } from 'lucide-svelte';

	import { memoApi } from '#lib/api/memo.ts';
	import type { MemoLocation, MemoView, TagCount } from '#lib/types/memo.ts';
	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { authState } from '#lib/state/auth.svelte.ts';
	import { confirmDeleteState } from '#lib/state/confirm-delete.svelte.ts';
	import { memosState } from '#lib/state/memos.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import {
		reverseGeocodeNearestPlace,
		searchPlaces,
		type PlaceSearchResult
	} from '#lib/utils/geocode.ts';
	import {
		getCurrentPositionUnified,
		getGeoErrorToastKey,
		openExternalMapLocation
	} from '#lib/utils/geolocation.ts';
	import { isAndroidTauri } from '#lib/utils/platform.ts';
	import AppShell from '#lib/components/layout/AppShell.svelte';
	import OsmMapCanvas, { type MapCluster } from '#lib/components/map/OsmMapCanvas.svelte';
	import MemoCard from '#lib/components/memo/MemoCard.svelte';
	import MemoEditor from '#lib/components/memo/MemoEditor.svelte';
	import TagTree from '#lib/components/tag/TagTree.svelte';
	import KonstaSkeleton from '#lib/components/ui/KonstaSkeleton.svelte';

	const DATA_SAVER_STORAGE_KEY = 'xmemos.map.dataSaver.v1';
	const searchListboxId = 'xm-map-search-results';

	let locatedMemos = $state<MemoView[]>([]);
	let loading = $state(true);
	let selectedTag = $state<string | null>(null);
	let selectedCluster = $state<MapCluster | null>(null);
	let droppedPin = $state<MemoLocation | null>(null);
	let editorOpened = $state(false);
	let editingMemo = $state<MemoView | null>(null);
	let composeLocation = $state<MemoLocation | null>(null);
	let detailPanelEl = $state<HTMLElement | null>(null);
	let mapCanvasRef = $state<ReturnType<typeof OsmMapCanvas> | null>(null);
	let loadSeq = 0;

	let offlineOnly = $state(false);
	let autoOfflineFallback = $state(false);
	let effectiveOfflineOnly = $derived(offlineOnly || autoOfflineFallback);
	let locatingGps = $state(false);

	let searchQuery = $state('');
	let searchResults = $state<PlaceSearchResult[]>([]);
	let searching = $state(false);
	let searchOpen = $state(false);
	let activeSearchIndex = $state(-1);
	let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let searchAbort: AbortController | null = null;

	let pinGeocodeSeq = 0;
	let reverseAbort: AbortController | null = null;
	let gpsAbortController: AbortController | null = null;

	let focusMemoUid = $derived(page.url.searchParams.get('memo'));

	// Map-scoped Tags: derived ONLY from memos with saved locations (separate from Home/Explore tags)
	let mapTags = $derived.by((): TagCount[] => {
		const counts = new Map<string, number>();
		for (const m of locatedMemos) {
			for (const t of m.memo.payload.tags) {
				counts.set(t, (counts.get(t) ?? 0) + 1);
			}
		}
		return Array.from(counts.entries())
			.map(([name, count]) => ({ name, count }))
			.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
	});

	let visibleMemos = $derived.by((): MemoView[] => {
		if (!selectedTag) return locatedMemos;
		const prefix = `${selectedTag}/`;
		return locatedMemos.filter((m) =>
			m.memo.payload.tags.some((t) => t === selectedTag || t.startsWith(prefix))
		);
	});

	onMount(() => {
		try {
			offlineOnly = window.localStorage.getItem(DATA_SAVER_STORAGE_KEY) === '1';
		} catch {
			// Ignore localStorage access errors
		}
	});

	function toggleDataSaver(): void {
		offlineOnly = !offlineOnly;
		try {
			window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, offlineOnly ? '1' : '0');
		} catch {
			// Ignore localStorage write errors
		}
	}

	function cancelPendingSearch(): void {
		if (searchDebounceTimer) {
			clearTimeout(searchDebounceTimer);
			searchDebounceTimer = null;
		}
		if (searchAbort) {
			searchAbort.abort();
			searchAbort = null;
		}
	}

	function cancelPendingReverse(): void {
		if (reverseAbort) {
			reverseAbort.abort();
			reverseAbort = null;
		}
	}

	function cancelPendingGps(): void {
		if (gpsAbortController) {
			gpsAbortController.abort();
			gpsAbortController = null;
		}
		locatingGps = false;
	}

	function handleSearchInput(): void {
		const q = searchQuery.trim();
		activeSearchIndex = -1;
		cancelPendingSearch();
		if (q.length < 2) {
			searchResults = [];
			searching = false;
			searchOpen = false;
			return;
		}
		searching = true;
		searchOpen = true;
		searchDebounceTimer = setTimeout(() => {
			searchDebounceTimer = null;
			const controller = new AbortController();
			searchAbort = controller;
			void searchPlaces(q, i18n.bcp47, controller.signal)
				.then((results) => {
					if (controller.signal.aborted) return;
					searchResults = results;
					activeSearchIndex = results.length > 0 ? 0 : -1;
				})
				.catch(() => {
					if (controller.signal.aborted) return;
					searchResults = [];
					activeSearchIndex = -1;
				})
				.finally(() => {
					if (!controller.signal.aborted) {
						searching = false;
						if (searchAbort === controller) searchAbort = null;
					}
				});
		}, 400);
	}

	function clearSearch(): void {
		cancelPendingSearch();
		searchQuery = '';
		searchResults = [];
		searching = false;
		searchOpen = false;
		activeSearchIndex = -1;
	}

	function selectSearchResult(result: PlaceSearchResult): void {
		cancelPendingSearch();
		cancelPendingReverse();
		selectedCluster = null;
		droppedPin = {
			placeholder: result.label || result.displayName,
			latitude: result.latitude,
			longitude: result.longitude
		};
		searchQuery = '';
		searchResults = [];
		searchOpen = false;
		searching = false;
		activeSearchIndex = -1;
		void tick().then(() => {
			mapCanvasRef?.fitAllResults();
			void scrollDetailIntoViewOnMobile();
		});
	}

	function handleSearchKeydown(event: KeyboardEvent): void {
		if (!searchOpen) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (searchResults.length > 0) {
				activeSearchIndex = (activeSearchIndex + 1) % searchResults.length;
			}
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (searchResults.length > 0) {
				activeSearchIndex = (activeSearchIndex - 1 + searchResults.length) % searchResults.length;
			}
		} else if (event.key === 'Enter') {
			const selected = activeSearchIndex >= 0 ? searchResults[activeSearchIndex] : undefined;
			if (selected) {
				event.preventDefault();
				selectSearchResult(selected);
			}
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			searchOpen = false;
			activeSearchIndex = -1;
		}
	}

	async function handleLocateMe(): Promise<void> {
		cancelPendingGps();
		const controller = new AbortController();
		gpsAbortController = controller;
		locatingGps = true;
		try {
			const res = await getCurrentPositionUnified({ signal: controller.signal });
			if (controller.signal.aborted || gpsAbortController !== controller) return;
			if (res.ok && typeof res.latitude === 'number' && typeof res.longitude === 'number') {
				handleDropPin(res.latitude, res.longitude);
				void tick().then(() => {
					mapCanvasRef?.fitAllResults();
				});
			} else {
				toastState.show(i18n.t(getGeoErrorToastKey(res.errorCode)), 'error');
			}
		} finally {
			if (gpsAbortController === controller) {
				gpsAbortController = null;
				locatingGps = false;
			}
		}
	}

	async function openInOsmAnd(loc: MemoLocation): Promise<void> {
		const openedWith = await openExternalMapLocation(loc.latitude, loc.longitude, loc.placeholder);
		if (openedWith === 'web' && isAndroidTauri()) {
			toastState.show(i18n.t('map.openedInBrowser'), 'info');
		}
	}

	function upsertLocatedMemo(saved: MemoView): void {
		if (saved.memo.rowStatus === 'NORMAL' && saved.memo.payload.location) {
			const exists = locatedMemos.some((m) => m.memo.id === saved.memo.id);
			locatedMemos = exists
				? locatedMemos.map((m) => (m.memo.id === saved.memo.id ? saved : m))
				: [saved, ...locatedMemos];
		} else {
			locatedMemos = locatedMemos.filter((m) => m.memo.id !== saved.memo.id);
		}
		if (selectedCluster) {
			const updatedList = selectedCluster.memos
				.map((m) => (m.memo.id === saved.memo.id ? saved : m))
				.filter((m) => m.memo.rowStatus === 'NORMAL' && Boolean(m.memo.payload.location));
			if (updatedList.length > 0) {
				selectedCluster = { ...selectedCluster, memos: updatedList };
			} else {
				selectedCluster = null;
			}
		}
		memosState.replaceItem(saved);
	}

	function removeLocatedMemo(memoId: number): void {
		locatedMemos = locatedMemos.filter((m) => m.memo.id !== memoId);
		memosState.items = memosState.items.filter((m) => m.memo.id !== memoId);
		if (selectedCluster) {
			const remaining = selectedCluster.memos.filter((m) => m.memo.id !== memoId);
			selectedCluster = remaining.length > 0 ? { ...selectedCluster, memos: remaining } : null;
		}
		void memosState.loadSidebarMetadata(authState.currentUser?.id ?? null);
	}

	async function scrollDetailIntoViewOnMobile(): Promise<void> {
		if (typeof window !== 'undefined' && window.innerWidth < 1024) {
			await tick();
			detailPanelEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
		}
	}

	function handleSelectCluster(cluster: MapCluster): void {
		cancelPendingReverse();
		droppedPin = null;
		selectedCluster = cluster;
		void scrollDetailIntoViewOnMobile();
	}

	function handleDropPin(lat: number, lng: number): void {
		cancelPendingReverse();
		selectedCluster = null;
		const seq = ++pinGeocodeSeq;
		const controller = new AbortController();
		reverseAbort = controller;
		droppedPin = {
			placeholder: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
			latitude: lat,
			longitude: lng
		};
		void scrollDetailIntoViewOnMobile();
		void reverseGeocodeNearestPlace(lat, lng, i18n.bcp47, controller.signal)
			.then((place) => {
				if (seq !== pinGeocodeSeq || controller.signal.aborted || !place || !droppedPin) return;
				droppedPin = { ...droppedPin, placeholder: place };
			})
			.finally(() => {
				if (reverseAbort === controller) reverseAbort = null;
			});
	}

	function openWriteHere(loc: MemoLocation): void {
		editingMemo = null;
		composeLocation = { ...loc };
		editorOpened = true;
	}

	function handleEdit(view: MemoView): void {
		editingMemo = view;
		composeLocation = null;
		editorOpened = true;
	}

	async function handlePin(view: MemoView): Promise<void> {
		const updated = await memoApi.update({
			id: view.memo.id,
			pinned: !view.memo.pinned
		});
		upsertLocatedMemo(updated);
	}

	async function handleArchive(view: MemoView): Promise<void> {
		await memoApi.update({ id: view.memo.id, rowStatus: 'ARCHIVED' });
		removeLocatedMemo(view.memo.id);
		toastState.show(i18n.t('home.memoArchived'), 'info');
	}

	function handleDelete(view: MemoView): void {
		void confirmDeleteState.run({
			title: i18n.t('home.deleteMemoTitle'),
			message: i18n.t('home.deleteMemoMsg'),
			confirmLabel: i18n.t('common.delete'),
			onConfirm: async () => {
				await memoApi.delete(view.memo.id);
				removeLocatedMemo(view.memo.id);
				toastState.show(i18n.t('home.memoDeleted'), 'info');
			}
		});
	}

	onDestroy(() => {
		cancelPendingSearch();
		cancelPendingReverse();
		cancelPendingGps();
	});

	$effect(() => {
		const uid = authState.currentUser?.id ?? null;
		untrack(() => {
			const seq = ++loadSeq;
			loading = true;
			void memoApi
				.list({
					rowStatus: 'NORMAL',
					visibilityList: uid ? undefined : ['PUBLIC'],
					limit: 2000
				})
				.then((all) => {
					if (seq !== loadSeq) return;
					locatedMemos = all.filter(
						(m) =>
							m.memo.payload.location &&
							Number.isFinite(m.memo.payload.location.latitude) &&
							Number.isFinite(m.memo.payload.location.longitude)
					);
					if (focusMemoUid) {
						const target = locatedMemos.find((m) => m.memo.uid === focusMemoUid);
						if (target?.memo.payload.location) {
							selectedCluster = {
								id: `c-${target.memo.id}`,
								latitude: target.memo.payload.location.latitude,
								longitude: target.memo.payload.location.longitude,
								memos: [target],
								label:
									target.memo.payload.location.placeholder ||
									`${target.memo.payload.location.latitude.toFixed(4)}, ${target.memo.payload.location.longitude.toFixed(4)}`
							};
						}
					}
				})
				.catch((err: unknown) => {
					if (seq === loadSeq) {
						toastState.show(err instanceof Error ? err.message : String(err), 'error');
					}
				})
				.finally(() => {
					if (seq === loadSeq) loading = false;
				});
		});
	});
</script>

<AppShell title={i18n.t('map.title')} showFab={false}>
	{#snippet desktopLeftTags()}
		<TagTree
			tags={mapTags}
			{selectedTag}
			title={i18n.t('map.tagsTitle')}
			onSelectTag={(t) => {
				selectedTag = t;
				selectedCluster = null;
			}}
		/>
	{/snippet}

	<div class="flex flex-col gap-3 md:h-[calc(100dvh-5.25rem)] md:overflow-hidden">
		<!-- Status, Active Tag Pill & Data-Saver Toggle -->
		<div class="flex shrink-0 flex-wrap items-center justify-between gap-2 px-0.5">
			<div class="flex flex-wrap items-center gap-2 text-xs xm-text-secondary">
				<span class="inline-flex items-center gap-1.5 font-semibold xm-text-primary tabular-nums">
					<MapPin class="h-3.5 w-3.5 xm-text-accent" aria-hidden="true" />
					{i18n.t('map.pinnedCount', { count: visibleMemos.length })}
				</span>
				<span class="hidden xm-text-muted sm:inline">•</span>
				<span class="hidden xm-text-muted sm:inline">{i18n.t('map.hintTapToPin')}</span>
				{#if selectedTag}
					<Chip
						deleteButton
						class="min-h-[44px] !text-xs md:min-h-0"
						onDelete={() => (selectedTag = null)}
					>
						#{selectedTag}
					</Chip>
				{/if}
			</div>

			<button
				type="button"
				aria-pressed={effectiveOfflineOnly}
				class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] md:min-h-[34px] {effectiveOfflineOnly
					? 'border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] text-[var(--xm-accent)]'
					: 'border-[var(--xm-border)] bg-[var(--xm-surface)] text-[var(--xm-text-secondary)] hover:bg-[var(--xm-surface-subtle)] hover:text-[var(--xm-text-primary)]'}"
				onclick={toggleDataSaver}
			>
				<WifiOff class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
				<span>{effectiveOfflineOnly ? i18n.t('map.dataSaverActive') : i18n.t('map.dataSaver')}</span>
			</button>
		</div>

		<!-- Place Search Bar -->
		<div class="relative z-30 shrink-0">
			<div class="relative flex items-center">
				<Search
					class="pointer-events-none absolute left-3 h-4 w-4 xm-text-muted"
					aria-hidden="true"
				/>
				<input
					type="search"
					role="combobox"
					aria-expanded={searchOpen}
					aria-controls={searchOpen && !searching && searchResults.length > 0 ? searchListboxId : undefined}
					aria-autocomplete="list"
					aria-activedescendant={activeSearchIndex >= 0
						? `${searchListboxId}-opt-${activeSearchIndex}`
						: undefined}
					aria-label={i18n.t('map.searchPlaceholder')}
					placeholder={i18n.t('map.searchPlaceholder')}
					bind:value={searchQuery}
					oninput={handleSearchInput}
					onkeydown={handleSearchKeydown}
					onfocus={() => {
						if (searchResults.length > 0 || searching) searchOpen = true;
					}}
					class="min-h-[44px] w-full rounded-xl border border-[var(--xm-input-border)] bg-[var(--xm-input-bg)] py-2 pr-12 pl-9 text-base md:pr-10 xm-text-primary placeholder:xm-text-muted focus:border-[var(--xm-accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--xm-accent)]/30 md:min-h-[38px] md:text-sm"
				/>
				{#if searchQuery}
					<button
						type="button"
						aria-label={i18n.t('home.clearSearch')}
						class="absolute right-0.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg xm-text-muted transition-colors hover:bg-[var(--xm-surface-subtle)] hover:text-[var(--xm-text-primary)] md:h-8 md:w-8"
						onclick={clearSearch}
					>
						<X class="h-4 w-4" aria-hidden="true" />
					</button>
				{/if}
			</div>

			{#if searchOpen}
				<div
					class="absolute right-0 left-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-[var(--xm-border)] bg-[var(--xm-surface-elevated)] shadow-lg"
				>
					<div aria-live="polite" class="sr-only">
						{#if searching}
							{i18n.t('map.searching')}
						{:else if searchResults.length === 0}
							{i18n.t('map.noSearchResults')}
						{:else}
							{searchResults.length}
						{/if}
					</div>

					{#if searching}
						<div class="flex min-h-[44px] items-center gap-2 px-3 py-2 text-sm xm-text-secondary">
							<Loader2 class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
							<span>{i18n.t('map.searching')}</span>
						</div>
					{:else if searchResults.length === 0}
						<div class="flex min-h-[44px] items-center px-3 py-2 text-sm xm-text-muted">
							{i18n.t('map.noSearchResults')}
						</div>
					{:else}
						<ul id={searchListboxId} role="listbox" class="divide-y divide-[var(--xm-border)]">
							{#each searchResults as item, idx (`${item.latitude},${item.longitude},${idx}`)}
								<li role="presentation">
									<button
										id={`${searchListboxId}-opt-${idx}`}
										role="option"
										aria-selected={activeSearchIndex === idx}
										type="button"
										class="flex min-h-[44px] w-full cursor-pointer flex-col items-start justify-center px-3 py-2 text-left transition-colors {activeSearchIndex ===
										idx
											? 'bg-[var(--xm-surface-subtle)]'
											: 'hover:bg-[var(--xm-surface-subtle)]'}"
										onmouseenter={() => (activeSearchIndex = idx)}
										onclick={() => selectSearchResult(item)}
									>
										<span class="w-full truncate text-sm font-medium xm-text-primary">
											{item.label}
										</span>
										{#if item.displayName && item.displayName !== item.label}
											<span class="w-full truncate text-xs xm-text-muted">
												{item.displayName}
											</span>
										{/if}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		</div>

		{#if loading && locatedMemos.length === 0}
			<KonstaSkeleton variant="memo" count={2} label={i18n.t('common.loading')} />
		{:else}
			<div class="flex flex-col gap-3.5 md:min-h-0 md:flex-1 lg:flex-row">
				<!-- Mobile & Tablet/iPad (< 1024px): Map-Scoped Tags (moved to Desktop Left Rail on lg+) -->
				{#if mapTags.length > 0}
					<div class="order-3 shrink-0 lg:hidden">
						<TagTree
							tags={mapTags}
							{selectedTag}
							title={i18n.t('map.tagsTitle')}
							onSelectTag={(t) => {
								selectedTag = t;
								selectedCluster = null;
							}}
						/>
					</div>
				{/if}

				<!-- Interactive OpenStreetMap Offline-First Canvas -->
				<div
					class="order-1 h-[min(66dvh,540px)] min-h-[380px] w-full min-w-0 shrink-0 md:h-[min(72dvh,680px)] md:max-h-full md:flex-1 md:shrink"
				>
					<OsmMapCanvas
						bind:this={mapCanvasRef}
						memos={visibleMemos}
						selectedClusterId={selectedCluster?.id ?? null}
						{droppedPin}
						{focusMemoUid}
						controlsPosition="bottom-right"
						{offlineOnly}
						{locatingGps}
						onLocateMe={handleLocateMe}
						onSelectCluster={handleSelectCluster}
						onDropPin={handleDropPin}
						onOfflineFallbackChange={(active) => {
							autoOfflineFallback = active;
						}}
					/>
				</div>

				<!-- Selected Location / Dropped Pin Detail Panel (Right on Desktop, Below on Mobile) -->
				{#if selectedCluster || droppedPin}
					{@const activeLoc = selectedCluster
						? {
								placeholder: selectedCluster.label,
								latitude: selectedCluster.latitude,
								longitude: selectedCluster.longitude
							}
						: droppedPin!}
					<aside
						bind:this={detailPanelEl}
						aria-label={i18n.t('map.selectedMemos')}
						class="order-2 flex w-full flex-col overflow-hidden rounded-2xl border border-[var(--xm-border)] bg-[var(--xm-surface)] lg:h-full lg:w-[356px] lg:shrink-0 xl:w-[388px]"
					>
						<div
							class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--xm-divider)] px-4 py-3"
						>
							<div class="min-w-0">
								<h2 class="truncate text-sm font-bold xm-text-primary">
									{selectedCluster
										? selectedCluster.label
										: droppedPin?.placeholder || i18n.t('map.newPinTitle')}
								</h2>
								<p class="truncate text-[11px] xm-text-muted tabular-nums">
									{activeLoc.latitude.toFixed(5)}, {activeLoc.longitude.toFixed(5)}
								</p>
							</div>
							<button
								type="button"
								aria-label={i18n.t('common.close')}
								class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full xm-text-secondary transition-colors hover:bg-[var(--xm-surface-subtle)] hover:text-[var(--xm-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] md:h-9 md:w-9"
								onclick={() => {
									cancelPendingReverse();
									selectedCluster = null;
									droppedPin = null;
								}}
							>
								<X class="h-4 w-4" aria-hidden="true" />
							</button>
						</div>

						<div class="min-h-0 flex-1 space-y-3 p-3.5 lg:overflow-y-auto">
							{#if selectedCluster}
								{#each selectedCluster.memos as view (view.memo.id)}
									<MemoCard
										{view}
										onEdit={handleEdit}
										onPin={handlePin}
										onArchive={handleArchive}
										onDelete={handleDelete}
										onToggleTask={async (id, idx) => {
											const updated = await memoApi.toggleTask(id, idx);
											upsertLocatedMemo(updated);
										}}
										onToggleReaction={async (v, emoji) => {
											const reactions = await memoApi.toggleReaction(v.memo.uid, emoji);
											upsertLocatedMemo({ ...v, reactions });
										}}
										onSelectTag={(tag) => {
											selectedTag = selectedTag === tag ? null : tag;
										}}
									/>
								{/each}
							{:else if droppedPin}
								<div class="space-y-3 py-6 text-center">
									<MapPin class="mx-auto h-7 w-7 xm-text-accent" aria-hidden="true" />
									<p class="text-xs leading-relaxed xm-text-secondary">
										{i18n.t('map.droppedPinDesc')}
									</p>
								</div>
							{/if}
						</div>

						<!-- Footer Actions: Write Here + Open in OsmAnd -->
						<div
							class="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--xm-divider)] p-3"
						>
							{#if authState.isAuthenticated}
								<div class="min-w-0 flex-1">
									<Button
										small
										rounded
										class="min-h-[44px] md:min-h-[38px]"
										onclick={() => openWriteHere(activeLoc)}
									>
										<Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
										{i18n.t('map.writeHere')}
									</Button>
								</div>
							{/if}
							<button
								type="button"
								class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--xm-border)] bg-[var(--xm-surface-elevated)] px-4 text-xs font-semibold text-[var(--xm-text-primary)] transition-colors hover:bg-[var(--xm-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] md:min-h-[38px]"
								onclick={() => openInOsmAnd(activeLoc)}
							>
								<Navigation class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
								<span>{i18n.t('map.openOsmAnd')}</span>
							</button>
						</div>
					</aside>
				{/if}
			</div>
		{/if}
	</div>
</AppShell>

{#if editorOpened}
	<MemoEditor
		opened={editorOpened}
		{editingMemo}
		initialLocation={editingMemo ? null : composeLocation}
		onSaved={(saved) => {
			upsertLocatedMemo(saved);
			droppedPin = null;
			void memosState.loadSidebarMetadata(authState.currentUser?.id ?? null);
		}}
		onClose={() => {
			editorOpened = false;
			editingMemo = null;
			composeLocation = null;
		}}
	/>
{/if}
