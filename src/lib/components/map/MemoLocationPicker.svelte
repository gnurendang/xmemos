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
	import { onDestroy } from 'svelte';
	import { Check, Crosshair, Loader2, MapPin, Search, Trash2, X } from 'lucide-svelte';

	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import type { MemoLocation } from '#lib/types/memo.ts';
	import {
		reverseGeocodeNearestPlace,
		searchPlaces,
		type PlaceSearchResult
	} from '#lib/utils/geocode.ts';
	import { getCurrentPositionUnified, getGeoErrorToastKey } from '#lib/utils/geolocation.ts';
	import OsmMapCanvas from '#lib/components/map/OsmMapCanvas.svelte';

	let {
		latitude = $bindable(''),
		longitude = $bindable(''),
		placeholder = $bindable(''),
		parsedLocation,
		offlineOnly = false,
		onDone,
		onClear
	}: {
		latitude: string;
		longitude: string;
		placeholder: string;
		parsedLocation: MemoLocation | null;
		offlineOnly?: boolean;
		onDone: () => void;
		onClear: () => void;
	} = $props();

	let searchQuery = $state('');
	let searchResults = $state<PlaceSearchResult[]>([]);
	let searching = $state(false);
	let searchOpen = $state(false);
	let activeIndex = $state(-1);
	let locatingGps = $state(false);
	let resolvingPlace = $state(false);
	let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let reverseDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let searchAbort: AbortController | null = null;
	let reverseAbort: AbortController | null = null;
	let gpsAbortController: AbortController | null = null;
	let reverseSeq = 0;

	const listboxId = 'xm-location-picker-results';
	const placeNameId = 'xm-location-picker-place';
	const latId = 'xm-location-picker-lat';
	const lngId = 'xm-location-picker-lng';
	const coordErrorId = 'xm-location-picker-coord-error';

	const hasAnyCoordInput = $derived(latitude.trim().length > 0 || longitude.trim().length > 0);
	const coordError = $derived.by(() => {
		if (!hasAnyCoordInput) return false;
		const latTrim = latitude.trim();
		const lngTrim = longitude.trim();
		if (!latTrim || !lngTrim) return true;
		const latVal = Number(latTrim);
		const lngVal = Number(lngTrim);
		return (
			!Number.isFinite(latVal) ||
			!Number.isFinite(lngVal) ||
			latVal < -90 ||
			latVal > 90 ||
			lngVal < -180 ||
			lngVal > 180
		);
	});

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
		if (reverseDebounceTimer) {
			clearTimeout(reverseDebounceTimer);
			reverseDebounceTimer = null;
		}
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

	function triggerReverseGeocode(lat: number, lng: number, debounceMs = 0): void {
		cancelPendingReverse();
		const seq = ++reverseSeq;
		const run = () => {
			reverseDebounceTimer = null;
			const controller = new AbortController();
			reverseAbort = controller;
			resolvingPlace = true;
			void reverseGeocodeNearestPlace(lat, lng, i18n.bcp47, controller.signal)
				.then((place) => {
					if (seq !== reverseSeq || controller.signal.aborted || !place) return;
					placeholder = place;
				})
				.finally(() => {
					if (seq === reverseSeq) {
						resolvingPlace = false;
						if (reverseAbort === controller) reverseAbort = null;
					}
				});
		};
		if (debounceMs > 0) {
			reverseDebounceTimer = setTimeout(run, debounceMs);
		} else {
			run();
		}
	}

	function handleMapTap(lat: number, lng: number): void {
		latitude = lat.toFixed(6);
		longitude = lng.toFixed(6);
		triggerReverseGeocode(lat, lng, 0);
	}

	function handleManualCoordInput(): void {
		const latTrim = latitude.trim();
		const lngTrim = longitude.trim();
		if (!latTrim || !lngTrim) {
			cancelPendingReverse();
			resolvingPlace = false;
			return;
		}
		const latVal = Number(latTrim);
		const lngVal = Number(lngTrim);
		if (
			Number.isFinite(latVal) &&
			Number.isFinite(lngVal) &&
			latVal >= -90 &&
			latVal <= 90 &&
			lngVal >= -180 &&
			lngVal <= 180
		) {
			triggerReverseGeocode(latVal, lngVal, 500);
		} else {
			cancelPendingReverse();
			resolvingPlace = false;
		}
	}

	async function handleUseGps(): Promise<void> {
		cancelPendingGps();
		const controller = new AbortController();
		gpsAbortController = controller;
		locatingGps = true;
		try {
			const res = await getCurrentPositionUnified({ signal: controller.signal });
			if (controller.signal.aborted || gpsAbortController !== controller) return;
			if (res.ok && typeof res.latitude === 'number' && typeof res.longitude === 'number') {
				latitude = res.latitude.toFixed(6);
				longitude = res.longitude.toFixed(6);
				triggerReverseGeocode(res.latitude, res.longitude, 0);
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

	function handleSearchInput(): void {
		const q = searchQuery.trim();
		activeIndex = -1;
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
					activeIndex = results.length > 0 ? 0 : -1;
				})
				.catch(() => {
					if (controller.signal.aborted) return;
					searchResults = [];
					activeIndex = -1;
				})
				.finally(() => {
					if (!controller.signal.aborted) {
						searching = false;
						if (searchAbort === controller) searchAbort = null;
					}
				});
		}, 400);
	}

	function selectSearchResult(result: PlaceSearchResult): void {
		cancelPendingSearch();
		cancelPendingReverse();
		resolvingPlace = false;
		latitude = result.latitude.toFixed(6);
		longitude = result.longitude.toFixed(6);
		placeholder = result.label || result.displayName;
		searchQuery = '';
		searchResults = [];
		searchOpen = false;
		searching = false;
		activeIndex = -1;
	}

	function clearSearch(): void {
		cancelPendingSearch();
		searchQuery = '';
		searchResults = [];
		searching = false;
		searchOpen = false;
		activeIndex = -1;
	}

	function handleSearchKeydown(event: KeyboardEvent): void {
		if (!searchOpen) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (searchResults.length > 0) {
				activeIndex = (activeIndex + 1) % searchResults.length;
			}
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (searchResults.length > 0) {
				activeIndex = (activeIndex - 1 + searchResults.length) % searchResults.length;
			}
		} else if (event.key === 'Enter') {
			const selected = activeIndex >= 0 ? searchResults[activeIndex] : undefined;
			if (selected) {
				event.preventDefault();
				selectSearchResult(selected);
			}
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			searchOpen = false;
			activeIndex = -1;
		}
	}

	onDestroy(() => {
		cancelPendingSearch();
		cancelPendingReverse();
		cancelPendingGps();
	});
</script>

<div
	class="shrink-0 space-y-3 rounded-2xl border border-[var(--xm-border)] bg-[var(--xm-surface)] p-3"
>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex min-w-0 items-center gap-1.5 text-sm font-semibold xm-text-primary">
			<MapPin class="h-4 w-4 shrink-0 xm-text-accent" aria-hidden="true" />
			<span class="truncate">{placeholder || i18n.t('map.newPinTitle')}</span>
		</div>

		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				disabled={locatingGps}
				aria-busy={locatingGps}
				class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--xm-border)] bg-[var(--xm-surface-elevated)] px-3 text-xs font-medium xm-text-primary transition-colors hover:bg-[var(--xm-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] disabled:cursor-wait disabled:opacity-70 md:min-h-[34px]"
				onclick={handleUseGps}
			>
				{#if locatingGps}
					<Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
				{:else}
					<Crosshair class="h-3.5 w-3.5" aria-hidden="true" />
				{/if}
				<span>{i18n.t('map.useGps')}</span>
			</button>

			{#if parsedLocation || hasAnyCoordInput || placeholder.trim()}
				<button
					type="button"
					class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--xm-border)] bg-[var(--xm-surface-elevated)] px-3 text-xs font-medium xm-text-secondary transition-colors hover:bg-[var(--xm-surface-hover)] hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] md:min-h-[34px]"
					onclick={() => {
						cancelPendingReverse();
						onClear();
					}}
				>
					<Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
					<span>{i18n.t('editor.removeLocation')}</span>
				</button>
			{/if}

			<button
				type="button"
				class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--xm-accent-btn)] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--xm-accent)] md:min-h-[34px]"
				onclick={onDone}
			>
				<Check class="h-3.5 w-3.5" aria-hidden="true" />
				<span>{i18n.t('map.done')}</span>
			</button>
		</div>
	</div>

	<div class="relative z-20">
		<div class="relative flex items-center">
			<Search
				class="pointer-events-none absolute left-3 h-4 w-4 xm-text-muted"
				aria-hidden="true"
			/>
			<input
				type="search"
				role="combobox"
				aria-expanded={searchOpen}
				aria-controls={searchOpen && !searching && searchResults.length > 0 ? listboxId : undefined}
				aria-autocomplete="list"
				aria-activedescendant={activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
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
				class="absolute right-0 left-0 top-full z-30 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-[var(--xm-border)] bg-[var(--xm-surface-elevated)] shadow-lg"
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
					<ul id={listboxId} role="listbox" class="divide-y divide-[var(--xm-border)]">
						{#each searchResults as item, idx (`${item.latitude},${item.longitude},${idx}`)}
							<li role="presentation">
								<button
									id={`${listboxId}-opt-${idx}`}
									role="option"
									aria-selected={activeIndex === idx}
									type="button"
									class="flex min-h-[44px] w-full cursor-pointer flex-col items-start justify-center px-3 py-2 text-left transition-colors {activeIndex ===
									idx
										? 'bg-[var(--xm-surface-subtle)]'
										: 'hover:bg-[var(--xm-surface-subtle)]'}"
									onmouseenter={() => (activeIndex = idx)}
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

	<div class="h-[260px] w-full sm:h-[300px] md:h-[320px]">
		<OsmMapCanvas
			pickerMode
			controlsPosition="top-right"
			droppedPin={parsedLocation}
			{offlineOnly}
			onDropPin={handleMapTap}
			onLocateMe={handleUseGps}
			{locatingGps}
		/>
	</div>

	<div class="space-y-2.5">
		<div>
			<div class="mb-1 flex items-center justify-between gap-2">
				<label for={placeNameId} class="text-xs font-medium xm-text-secondary">
					{i18n.t('map.placeNameLabel')}
				</label>
				{#if resolvingPlace}
					<span class="inline-flex items-center gap-1 text-[11px] xm-text-muted" aria-live="polite">
						<Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
						{i18n.t('map.resolvingPlace')}
					</span>
				{/if}
			</div>
			<input
				id={placeNameId}
				type="text"
				placeholder={i18n.t('editor.locationPlaceholder')}
				bind:value={placeholder}
				class="min-h-[44px] w-full rounded-xl border border-[var(--xm-input-border)] bg-[var(--xm-input-bg)] px-3 py-2 text-base xm-text-primary placeholder:xm-text-muted focus:border-[var(--xm-accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--xm-accent)]/30 md:min-h-[38px] md:text-sm"
			/>
		</div>

		<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
			<div>
				<label for={latId} class="mb-1 block text-xs font-medium xm-text-secondary">
					{i18n.t('map.latitudeLabel')}
				</label>
				<input
					id={latId}
					type="text"
					inputmode="decimal"
					placeholder="-6.402484"
					aria-invalid={coordError}
					aria-describedby={coordError ? coordErrorId : undefined}
					bind:value={latitude}
					oninput={handleManualCoordInput}
					class="min-h-[44px] w-full rounded-xl border bg-[var(--xm-input-bg)] px-3 py-2 text-base xm-text-primary tabular-nums placeholder:xm-text-muted focus:outline-none focus-visible:ring-2 md:min-h-[38px] md:text-sm {coordError
						? 'border-red-500 focus-visible:ring-red-500/30'
						: 'border-[var(--xm-input-border)] focus:border-[var(--xm-accent)] focus-visible:ring-[var(--xm-accent)]/30'}"
				/>
			</div>
			<div>
				<label for={lngId} class="mb-1 block text-xs font-medium xm-text-secondary">
					{i18n.t('map.longitudeLabel')}
				</label>
				<input
					id={lngId}
					type="text"
					inputmode="decimal"
					placeholder="106.794243"
					aria-invalid={coordError}
					aria-describedby={coordError ? coordErrorId : undefined}
					bind:value={longitude}
					oninput={handleManualCoordInput}
					class="min-h-[44px] w-full rounded-xl border bg-[var(--xm-input-bg)] px-3 py-2 text-base xm-text-primary tabular-nums placeholder:xm-text-muted focus:outline-none focus-visible:ring-2 md:min-h-[38px] md:text-sm {coordError
						? 'border-red-500 focus-visible:ring-red-500/30'
						: 'border-[var(--xm-input-border)] focus:border-[var(--xm-accent)] focus-visible:ring-[var(--xm-accent)]/30'}"
				/>
			</div>
		</div>

		{#if coordError}
			<p id={coordErrorId} role="alert" class="text-xs font-medium text-red-600 dark:text-red-400">
				{i18n.t('map.invalidCoords')}
			</p>
		{/if}
	</div>
</div>
