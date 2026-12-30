// Copyright (C) 2026 Xmemos Contributors
//
// This file is part of Xmemos.
//
// Xmemos is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Xmemos is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with Xmemos. If not, see https://www.gnu.org/licenses/.
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const GEOCODE_CACHE_KEY = 'xmemos.geocode.cache.v1';
const GEOCODE_SEARCH_CACHE_KEY = 'xmemos.geocode.search.v1';
const MAX_CACHE_ENTRIES = 250;
const MAX_SEARCH_CACHE_ENTRIES = 100;

export interface PlaceSearchResult {
	label: string;
	displayName: string;
	latitude: number;
	longitude: number;
}

interface NominatimAddress {
	neighbourhood?: string;
	suburb?: string;
	village?: string;
	town?: string;
	city_district?: string;
	city?: string;
	municipality?: string;
	county?: string;
	state_district?: string;
	state?: string;
	region?: string;
	country?: string;
}

interface NominatimResponse {
	error?: string;
	name?: string;
	display_name?: string;
	lat?: string;
	lon?: string;
	address?: NominatimAddress;
}

interface PhotonFeatureProperties {
	name?: string;
	locality?: string;
	district?: string;
	city?: string;
	county?: string;
	state?: string;
	country?: string;
}

interface PhotonFeature {
	geometry?: { coordinates?: number[] };
	properties?: PhotonFeatureProperties;
}

interface PhotonResponse {
	features?: PhotonFeature[];
}

const NOMINATIM_MIN_SPACING_MS = 1050;

interface SharedInFlightEntry<T> {
	promise: Promise<T>;
	controller: AbortController;
	waiters: number;
}

const memoryCache = new Map<string, string>();
const inFlightRequests = new Map<string, SharedInFlightEntry<string | null>>();
let storageLoaded = false;

const searchMemoryCache = new Map<string, PlaceSearchResult[]>();
const searchInFlightRequests = new Map<string, SharedInFlightEntry<PlaceSearchResult[]>>();
let searchStorageLoaded = false;

let lastNominatimRequestMs = 0;
let nominatimQueue: Promise<void> = Promise.resolve();

function cacheKey(lat: number, lng: number, lang = 'en'): string {
	const normalizedLang = (lang || 'en').trim().toLowerCase() || 'en';
	return `${normalizedLang}:${lat.toFixed(3)},${lng.toFixed(3)}`;
}

function waitForNominatimSlot(signal?: AbortSignal): Promise<boolean> {
	if (signal?.aborted) return Promise.resolve(false);

	const slot = nominatimQueue.then(async () => {
		if (signal?.aborted) return;
		const now = Date.now();
		const waitMs = Math.max(0, lastNominatimRequestMs + NOMINATIM_MIN_SPACING_MS - now);
		if (waitMs > 0) {
			await new Promise<void>((resolve) => {
				const onAbort = () => {
					clearTimeout(timer);
					resolve();
				};
				const timer = setTimeout(() => {
					if (signal) signal.removeEventListener('abort', onAbort);
					resolve();
				}, waitMs);
				if (signal) {
					signal.addEventListener('abort', onAbort, { once: true });
				}
			});
		}
		if (!signal?.aborted) {
			lastNominatimRequestMs = Date.now();
		}
	});

	nominatimQueue = slot.catch(() => {});
	return slot.then(() => !signal?.aborted);
}

function runSharedAbortableLookup<T>(
	map: Map<string, SharedInFlightEntry<T>>,
	key: string,
	emptyValue: T,
	signal: AbortSignal | undefined,
	execute: (sharedSignal: AbortSignal) => Promise<T>
): Promise<T> {
	if (signal?.aborted) return Promise.resolve(emptyValue);

	let entry = map.get(key);
	if (!entry) {
		const controller = new AbortController();
		const created: SharedInFlightEntry<T> = {
			controller,
			waiters: 0,
			promise: Promise.resolve(emptyValue)
		};
		created.promise = execute(controller.signal).finally(() => {
			if (map.get(key) === created) {
				map.delete(key);
			}
		});
		map.set(key, created);
		entry = created;
	}

	const activeEntry = entry;
	activeEntry.waiters += 1;

	return new Promise<T>((resolve) => {
		let settled = false;

		const onAbort = () => {
			releaseWaiter(true);
			resolve(emptyValue);
		};

		const releaseWaiter = (abortIfEmpty: boolean) => {
			if (settled) return;
			settled = true;
			if (signal) {
				signal.removeEventListener('abort', onAbort);
			}
			activeEntry.waiters = Math.max(0, activeEntry.waiters - 1);
			if (abortIfEmpty && activeEntry.waiters === 0) {
				activeEntry.controller.abort();
				if (map.get(key) === activeEntry) {
					map.delete(key);
				}
			}
		};

		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}

		activeEntry.promise.then(
			(value) => {
				if (settled) return;
				releaseWaiter(false);
				resolve(value);
			},
			() => {
				if (settled) return;
				releaseWaiter(false);
				resolve(emptyValue);
			}
		);
	});
}

function loadStorageCache(): void {
	if (storageLoaded || typeof window === 'undefined') return;
	storageLoaded = true;
	try {
		const raw = window.localStorage.getItem(GEOCODE_CACHE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, string>;
		for (const [k, v] of Object.entries(parsed)) {
			if (typeof v === 'string' && v.trim() && !isCoordinateOnlyLabel(v)) {
				memoryCache.set(k, v);
			}
		}
	} catch {
		// Ignore malformed localStorage cache
	}
}

function persistStorageCache(): void {
	if (typeof window === 'undefined') return;
	try {
		const entries = Array.from(memoryCache.entries()).slice(-MAX_CACHE_ENTRIES);
		window.localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
	} catch {
		// Ignore storage quota errors
	}
}

function loadSearchStorageCache(): void {
	if (searchStorageLoaded || typeof window === 'undefined') return;
	searchStorageLoaded = true;
	try {
		const raw = window.localStorage.getItem(GEOCODE_SEARCH_CACHE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, PlaceSearchResult[]>;
		for (const [k, v] of Object.entries(parsed)) {
			if (Array.isArray(v)) {
				searchMemoryCache.set(k, v);
			}
		}
	} catch {
		// Ignore malformed localStorage cache
	}
}

function persistSearchStorageCache(): void {
	if (typeof window === 'undefined') return;
	try {
		const entries = Array.from(searchMemoryCache.entries()).slice(-MAX_SEARCH_CACHE_ENTRIES);
		window.localStorage.setItem(
			GEOCODE_SEARCH_CACHE_KEY,
			JSON.stringify(Object.fromEntries(entries))
		);
	} catch {
		// Ignore storage quota errors
	}
}

/** Returns true if a location label is empty or contains only numeric lat/lng coordinates. */
export function isCoordinateOnlyLabel(label: string | null | undefined): boolean {
	if (!label) return true;
	const trimmed = label.trim();
	if (!trimmed) return true;
	return /^-?\d+(?:\.\d+)?°?\s*,\s*-?\d+(?:\.\d+)?°?$/.test(trimmed);
}

/** Formats latitude & longitude in Official Memos degree notation: "37.995400°, -123.020400°". */
export function formatCoordinates(lat: number, lng: number): string {
	return `${lat.toFixed(6)}°, ${lng.toFixed(6)}°`;
}

function dedupeParts(candidates: (string | undefined)[]): string | null {
	const parts: string[] = [];
	for (const part of candidates) {
		const clean = part?.trim();
		if (clean && !parts.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
			parts.push(clean);
		}
	}
	return parts.length > 0 ? parts.join(', ') : null;
}

/** Builds a concise, human-readable regional label (e.g. "Point Reyes, California, United States"). */
export function formatNominatimPlace(data: NominatimResponse): string | null {
	if (data.error) return null;
	const addr = data.address;
	if (addr) {
		const primary =
			addr.village ||
			addr.town ||
			addr.suburb ||
			addr.city_district ||
			addr.city ||
			addr.municipality ||
			addr.county ||
			addr.neighbourhood ||
			data.name;
		const secondary = addr.state || addr.region || addr.state_district;
		const formatted = dedupeParts([primary, secondary, addr.country]);
		if (formatted) return formatted;
	}

	if (data.display_name) {
		const segments = data.display_name
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		if (segments.length > 0) {
			return segments.slice(0, 3).join(', ');
		}
	}

	return null;
}

/** Formats a Komoot Photon (OpenStreetMap FOSS) reverse-geocode response into a regional label. */
export function formatPhotonPlace(data: PhotonResponse): string | null {
	const props = data.features?.[0]?.properties;
	if (!props) return null;
	const primary = props.city || props.locality || props.district || props.county || props.name;
	return dedupeParts([primary, props.state, props.country]);
}

async function fetchJsonWithTimeout<T>(
	url: string,
	timeoutMs: number,
	headers: Record<string, string>,
	externalSignal?: AbortSignal
): Promise<T | null> {
	if (externalSignal?.aborted) return null;

	const controller = new AbortController();
	const onExternalAbort = () => controller.abort();
	if (externalSignal) {
		externalSignal.addEventListener('abort', onExternalAbort, { once: true });
	}
	const timer = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const resp = await fetch(url, { headers, signal: controller.signal });
		if (!resp.ok) return null;
		return (await resp.json()) as T;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		if (externalSignal) {
			externalSignal.removeEventListener('abort', onExternalAbort);
		}
	}
}

async function queryNominatim(
	lat: number,
	lng: number,
	zoom: number,
	lang: string,
	signal?: AbortSignal
): Promise<string | null> {
	const ready = await waitForNominatimSlot(signal);
	if (!ready) return null;
	const url =
		`https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
		`&lat=${encodeURIComponent(lat.toFixed(6))}` +
		`&lon=${encodeURIComponent(lng.toFixed(6))}` +
		`&zoom=${zoom}&addressdetails=1`;
	const data = await fetchJsonWithTimeout<NominatimResponse>(
		url,
		3200,
		{
			Accept: 'application/json',
			'Accept-Language': lang
		},
		signal
	);
	return data ? formatNominatimPlace(data) : null;
}

async function queryPhoton(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
	const url =
		`https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat.toFixed(6))}` +
		`&lon=${encodeURIComponent(lng.toFixed(6))}&limit=1`;
	const data = await fetchJsonWithTimeout<PhotonResponse>(
		url,
		3000,
		{
			Accept: 'application/json'
		},
		signal
	);
	return data ? formatPhotonPlace(data) : null;
}

/** Returns a cached nearest region name synchronously if available. */
export function getCachedPlaceName(lat: number, lng: number, lang = 'en'): string | null {
	loadStorageCache();
	return memoryCache.get(cacheKey(lat, lng, lang)) ?? null;
}

/**
 * Resolves the nearest place/region name via multi-tier FOSS OpenStreetMap reverse geocoding:
 * 1. Instant localStorage/memory cache
 * 2. OpenStreetMap Nominatim (zoom=10 town/region, falling back to zoom=6 province/country for remote areas)
 * 3. Komoot Photon (OpenStreetMap FOSS fallback if Nominatim rate-limits or returns empty)
 * Always resolves cleanly without throwing and degrades gracefully offline.
 */
export async function reverseGeocodeNearestPlace(
	lat: number,
	lng: number,
	lang = 'en',
	signal?: AbortSignal
): Promise<string | null> {
	if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
	if (signal?.aborted) return null;
	loadStorageCache();
	const key = cacheKey(lat, lng, lang);
	const cached = memoryCache.get(key);
	if (cached) return cached;

	if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
		return null;
	}

	return runSharedAbortableLookup(inFlightRequests, key, null, signal, async (sharedSignal) => {
		let place = await queryNominatim(lat, lng, 10, lang, sharedSignal);
		if (sharedSignal.aborted) return null;
		if (!place) {
			place = await queryPhoton(lat, lng, sharedSignal);
		}
		if (sharedSignal.aborted) return null;
		if (!place) {
			place = await queryNominatim(lat, lng, 6, lang, sharedSignal);
		}
		if (sharedSignal.aborted) return null;
		if (place && !isCoordinateOnlyLabel(place)) {
			memoryCache.set(key, place);
			if (memoryCache.size > MAX_CACHE_ENTRIES) {
				const oldest = memoryCache.keys().next().value;
				if (oldest !== undefined) memoryCache.delete(oldest);
			}
			persistStorageCache();
			return place;
		}
		return null;
	});
}

async function searchNominatim(
	query: string,
	lang: string,
	signal?: AbortSignal
): Promise<PlaceSearchResult[]> {
	const ready = await waitForNominatimSlot(signal);
	if (!ready) return [];
	const url =
		`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1` +
		`&q=${encodeURIComponent(query)}`;
	const data = await fetchJsonWithTimeout<NominatimResponse[]>(
		url,
		3500,
		{
			Accept: 'application/json',
			'Accept-Language': lang
		},
		signal
	);
	if (!Array.isArray(data)) return [];

	const results: PlaceSearchResult[] = [];
	for (const item of data) {
		const latitude = Number(item.lat);
		const longitude = Number(item.lon);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
		const displayName = item.display_name?.trim() || formatNominatimPlace(item) || '';
		const label = formatNominatimPlace(item) || displayName;
		if (!label) continue;
		results.push({ label, displayName: displayName || label, latitude, longitude });
	}
	return results;
}

async function searchPhoton(query: string, signal?: AbortSignal): Promise<PlaceSearchResult[]> {
	const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5`;
	const data = await fetchJsonWithTimeout<PhotonResponse>(
		url,
		3200,
		{
			Accept: 'application/json'
		},
		signal
	);
	const features = data?.features;
	if (!Array.isArray(features)) return [];

	const results: PlaceSearchResult[] = [];
	for (const feature of features) {
		const coords = feature.geometry?.coordinates;
		const lon = coords?.[0];
		const lat = coords?.[1];
		if (typeof lat !== 'number' || typeof lon !== 'number') continue;
		if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
		const props = feature.properties;
		const primary =
			props?.name || props?.city || props?.locality || props?.district || props?.county;
		const label = dedupeParts([primary, props?.state, props?.country]) ?? '';
		if (!label) continue;
		results.push({ label, displayName: label, latitude: lat, longitude: lon });
	}
	return results;
}

/**
 * Forward geocodes a place query via Nominatim with Photon fallback and localStorage caching.
 */
export async function searchPlaces(
	query: string,
	lang = 'en',
	signal?: AbortSignal
): Promise<PlaceSearchResult[]> {
	const trimmed = query.trim();
	if (trimmed.length < 2 || signal?.aborted) return [];

	loadSearchStorageCache();
	const key = `${lang.toLowerCase()}::${trimmed.toLowerCase()}`;
	const cached = searchMemoryCache.get(key);
	if (cached) return cached;

	if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
		return [];
	}

	return runSharedAbortableLookup(searchInFlightRequests, key, [], signal, async (sharedSignal) => {
		let results = await searchNominatim(trimmed, lang, sharedSignal);
		if (sharedSignal.aborted) return [];
		if (results.length === 0) {
			results = await searchPhoton(trimmed, sharedSignal);
		}
		if (sharedSignal.aborted) return [];

		if (results.length > 0) {
			searchMemoryCache.set(key, results);
			if (searchMemoryCache.size > MAX_SEARCH_CACHE_ENTRIES) {
				const oldest = searchMemoryCache.keys().next().value;
				if (oldest !== undefined) searchMemoryCache.delete(oldest);
			}
			persistSearchStorageCache();
		}
		return results;
	});
}
