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

import type * as LeafletNS from 'leaflet';

export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_TILE_CACHE_NAME = 'xmemos-osm-tiles-v1';
const DEFAULT_MAX_CACHED_TILES = 400;
const PRUNE_INTERVAL_PUTS = 25;

// 1x1 transparent GIF so uncached/offline OSM tiles reveal the 60fps offline vector world map underneath
const TRANSPARENT_TILE_DATA_URL =
	'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const TILE_FETCH_TIMEOUT_MS = 8000;
const CIRCUIT_BREAKER_THRESHOLD = 3;

let cachedCachesRef: CacheStorage | undefined;
let cachedTileCachePromise: Promise<Cache> | null = null;

function openTileCache(): Promise<Cache> | null {
	const currentCaches = typeof globalThis !== 'undefined' ? globalThis.caches : undefined;
	if (!currentCaches || typeof currentCaches.open !== 'function') {
		return null;
	}
	if (cachedCachesRef !== currentCaches) {
		cachedCachesRef = currentCaches;
		cachedTileCachePromise = null;
	}
	if (!cachedTileCachePromise) {
		cachedTileCachePromise = currentCaches.open(OSM_TILE_CACHE_NAME).catch((err) => {
			if (cachedCachesRef === currentCaches) {
				cachedTileCachePromise = null;
			}
			throw err;
		});
	}
	return cachedTileCachePromise;
}

export interface OsmTileLayerOptions {
	offlineOnly?: boolean;
	maxCachedTiles?: number;
	onOnlineUnavailable?: () => void;
}

/**
 * Dynamically imports Leaflet + its stylesheet and safely unwraps ESM/CJS default exports.
 */
export async function loadLeaflet(): Promise<typeof LeafletNS> {
	const mod = (await import('leaflet')) as typeof LeafletNS & { default?: typeof LeafletNS };
	return mod.default && typeof mod.default.map === 'function' ? mod.default : mod;
}

/**
 * Lightweight, clearly legible offline-first SVG grid tile rendered only when the device is
 * truly offline (or tile loading fails) and the requested OpenStreetMap tile is not yet cached.
 */
export function createOfflineFallbackDataUrl(isDark: boolean): string {
	const bg = isDark ? '%231e232d' : '%23e8eef5';
	const grid = isDark ? '%2330394a' : '%23cbd5e1';
	const major = isDark ? '%233e4a61' : '%23b8c5d6';
	return (
		`data:image/svg+xml;utf8,` +
		`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">` +
		`<rect width="256" height="256" fill="${bg}"/>` +
		`<path d="M0 64H256M0 128H256M0 192H256M64 0V256M128 0V256M192 0V256" fill="none" stroke="${grid}" stroke-width="1"/>` +
		`<path d="M0 0H256V256" fill="none" stroke="${major}" stroke-width="1"/>` +
		`</svg>`
	);
}

/**
 * Evicts the oldest Cache API entries when the tile cache exceeds `maxEntries`.
 */
export async function pruneTileCache(
	cache: Cache,
	maxEntries = DEFAULT_MAX_CACHED_TILES
): Promise<number> {
	const cap = Math.max(0, Math.floor(maxEntries));
	const keys = await cache.keys();
	const excess = keys.length - cap;
	if (excess <= 0) return 0;

	let evicted = 0;
	for (let i = 0; i < excess; i++) {
		const req = keys[i];
		if (!req) continue;
		try {
			const deleted = await cache.delete(req);
			if (deleted) evicted += 1;
		} catch {
			// Ignore individual entry deletion errors
		}
	}
	return evicted;
}

function keyForCoords(coords: LeafletNS.Coords): string {
	return `${coords.z}:${coords.x}:${coords.y}`;
}

function isAbortError(err: unknown): boolean {
	return (
		(err instanceof DOMException && err.name === 'AbortError') ||
		(typeof err === 'object' &&
			err !== null &&
			'name' in err &&
			(err as { name?: unknown }).name === 'AbortError')
	);
}

/**
 * Creates an Android WebView-safe, offline-first OpenStreetMap TileLayer with bounded LRU cache
 * pruning, AbortController cancellation on tile unload/remove, and optional `offlineOnly` mode.
 */
export function createOfflineOsmTileLayer(
	leaflet: typeof LeafletNS,
	getIsDark: () => boolean,
	attribution = '&copy; OpenStreetMap contributors',
	options?: OsmTileLayerOptions
): LeafletNS.TileLayer {
	void getIsDark;
	const offlineOnly = options?.offlineOnly === true;
	const maxCachedTiles = options?.maxCachedTiles ?? DEFAULT_MAX_CACHED_TILES;
	const activeControllers = new Map<string, AbortController>();
	let putsSincePrune = 0;
	let consecutiveFailures = 0;

	const recordTileSuccess = () => {
		consecutiveFailures = 0;
	};

	const OfflineOsmTileLayer = leaflet.TileLayer.extend({
		createTile(coords: LeafletNS.Coords, done: LeafletNS.DoneCallback) {
			const img = document.createElement('img');
			img.alt = '';
			img.decoding = 'async';
			img.setAttribute('role', 'presentation');

			if (offlineOnly) {
				img.src = TRANSPARENT_TILE_DATA_URL;
				done(undefined, img);
				return img;
			}

			const url = (this as unknown as LeafletNS.TileLayer).getTileUrl(coords);
			const tileKey = keyForCoords(coords);
			const fallback = TRANSPARENT_TILE_DATA_URL;

			const prevController = activeControllers.get(tileKey);
			if (prevController) prevController.abort();
			const controller = new AbortController();
			activeControllers.set(tileKey, controller);

			let finished = false;
			let failureRecorded = false;

			const recordCacheMissFailure = () => {
				if (failureRecorded) return;
				failureRecorded = true;
				consecutiveFailures += 1;
				if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
					options?.onOnlineUnavailable?.();
				}
			};

			const cleanupController = () => {
				if (activeControllers.get(tileKey) === controller) {
					activeControllers.delete(tileKey);
				}
			};

			const finish = (err?: Error) => {
				if (finished) return;
				finished = true;
				cleanupController();
				done(err, img);
			};

			const finishFallback = () => {
				if (controller.signal.aborted) {
					cleanupController();
					return;
				}
				img.onload = () => finish();
				img.onerror = () => finish();
				img.src = fallback;
			};

			const loadDirectImage = () => {
				if (controller.signal.aborted) {
					cleanupController();
					return;
				}
				if (typeof navigator !== 'undefined' && navigator.onLine === false) {
					recordCacheMissFailure();
					finishFallback();
					return;
				}
				img.crossOrigin = 'anonymous';
				img.referrerPolicy = 'no-referrer-when-downgrade';
				img.onload = () => {
					recordTileSuccess();
					finish();
				};
				img.onerror = () => {
					recordCacheMissFailure();
					finishFallback();
				};
				img.src = url;
			};

			const loadBlob = (blob: Blob, onBlobError: () => void) => {
				if (controller.signal.aborted) {
					cleanupController();
					return;
				}
				const objUrl = URL.createObjectURL(blob);
				img.onload = () => {
					URL.revokeObjectURL(objUrl);
					recordTileSuccess();
					finish();
				};
				img.onerror = () => {
					URL.revokeObjectURL(objUrl);
					onBlobError();
				};
				img.src = objUrl;
			};

			const cachePromise = openTileCache();
			if (cachePromise) {
				void cachePromise
					.then(async (cache) => {
						if (controller.signal.aborted) return;
						const cached = await cache.match(url);
						if (controller.signal.aborted) return;
						if (cached) {
							const blob = await cached.blob();
							loadBlob(blob, loadDirectImage);
							return;
						}
						if (typeof navigator !== 'undefined' && navigator.onLine === false) {
							recordCacheMissFailure();
							finishFallback();
							return;
						}
						const fetchController = new AbortController();
						const onParentAbort = () => fetchController.abort();
						controller.signal.addEventListener('abort', onParentAbort, { once: true });
						const timeoutId = setTimeout(() => fetchController.abort(), TILE_FETCH_TIMEOUT_MS);
						try {
							const resp = await fetch(url, {
								mode: 'cors',
								cache: 'default',
								signal: fetchController.signal,
								referrerPolicy: 'no-referrer-when-downgrade'
							});
							if (controller.signal.aborted) return;
							if (!resp.ok) {
								recordCacheMissFailure();
								loadDirectImage();
								return;
							}
							void cache
								.put(url, resp.clone())
								.then(() => {
									putsSincePrune += 1;
									if (putsSincePrune >= PRUNE_INTERVAL_PUTS) {
										putsSincePrune = 0;
										return pruneTileCache(cache, maxCachedTiles);
									}
									return 0;
								})
								.catch(() => {});
							const blob = await resp.blob();
							loadBlob(blob, loadDirectImage);
						} catch (err) {
							if (controller.signal.aborted) {
								cleanupController();
								return;
							}
							if (isAbortError(err) && !fetchController.signal.aborted) {
								cleanupController();
								return;
							}
							recordCacheMissFailure();
							if (typeof navigator !== 'undefined' && navigator.onLine === false) {
								finishFallback();
								return;
							}
							loadDirectImage();
						} finally {
							clearTimeout(timeoutId);
							controller.signal.removeEventListener('abort', onParentAbort);
						}
					})
					.catch(() => {
						if (controller.signal.aborted) {
							cleanupController();
							return;
						}
						loadDirectImage();
					});
			} else {
				loadDirectImage();
			}

			return img;
		},

		onRemove(map: LeafletNS.Map) {
			for (const controller of activeControllers.values()) {
				controller.abort();
			}
			activeControllers.clear();
			const baseOnRemove = leaflet.TileLayer.prototype.onRemove as
				| ((m: LeafletNS.Map) => LeafletNS.TileLayer)
				| undefined;
			if (typeof baseOnRemove === 'function') {
				return baseOnRemove.call(this, map);
			}
			return this;
		}
	});

	const layer = new (OfflineOsmTileLayer as unknown as new (
		url: string,
		opts: LeafletNS.TileLayerOptions
	) => LeafletNS.TileLayer)(OSM_TILE_URL, {
		maxZoom: 19,
		crossOrigin: 'anonymous',
		noWrap: true,
		className: 'xm-osm-online-tiles',
		attribution,
		zIndex: 2,
		updateWhenIdle: true,
		updateWhenZooming: false,
		keepBuffer: 1
	});

	if (typeof layer.on === 'function') {
		layer.on('tileunload', (ev: LeafletNS.TileEvent) => {
			if (!ev.coords) return;
			const key = keyForCoords(ev.coords);
			const controller = activeControllers.get(key);
			if (controller) {
				controller.abort();
				activeControllers.delete(key);
			}
		});
	}

	return layer;
}

interface WebKitGestureEvent extends Event {
	scale?: number;
}

/**
 * Intercepts Desktop touchpad 2-finger pinch-to-zoom events (`wheel` with `ctrlKey: true` on
 * WebView2/Chromium/WebKitGTK, and `gesturestart`/`gesturechange`/`gestureend` on macOS WKWebView
 * and WebKitGTK) so pinching on the map smoothly zooms ONLY the Leaflet map and never zooms
 * the surrounding Xmemos desktop application UI.
 */
export function attachMapPinchZoomGuard(
	container: HTMLElement,
	mapInst: LeafletNS.Map
): () => void {
	let gestureBaseZoom = mapInst.getZoom();
	let pendingDeltaZoom = 0;
	let lastAnchorEvent: WheelEvent | null = null;
	let pinchRafId = 0;

	const clampZoom = (z: number): number => {
		const minZ = mapInst.getMinZoom();
		const maxZ = mapInst.getMaxZoom();
		return Math.min(maxZ, Math.max(minZ, z));
	};

	const flushPinchFrame = () => {
		pinchRafId = 0;
		const ev = lastAnchorEvent;
		const delta = pendingDeltaZoom;
		pendingDeltaZoom = 0;
		lastAnchorEvent = null;
		if (!ev || delta === 0) return;
		const nextZoom = clampZoom(mapInst.getZoom() + delta);
		if (Math.abs(nextZoom - mapInst.getZoom()) < 0.001) return;
		const anchor = mapInst.mouseEventToLatLng(ev);
		mapInst.setZoomAround(anchor, nextZoom, { animate: false });
	};

	const onWheel = (event: WheelEvent) => {
		if (!event.ctrlKey) return;
		event.preventDefault();
		event.stopPropagation();

		// Normalize touchpad pinch deltaMode (pixel/line/page) & coalesce into 60/120fps rAF
		const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
		const normalized = Math.max(-60, Math.min(60, event.deltaY * scale));
		const delta = -normalized * 0.015;
		if (!Number.isFinite(delta) || delta === 0) return;

		pendingDeltaZoom += delta;
		lastAnchorEvent = event;
		if (pinchRafId === 0) {
			pinchRafId = requestAnimationFrame(flushPinchFrame);
		}
	};

	const onGestureStart = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		gestureBaseZoom = mapInst.getZoom();
	};

	const onGestureChange = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
		const scale = (event as WebKitGestureEvent).scale;
		if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return;
		const nextZoom = clampZoom(gestureBaseZoom + Math.log2(scale));
		mapInst.setZoom(nextZoom, { animate: false });
	};

	const onGestureEnd = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
	};

	container.addEventListener('wheel', onWheel, { passive: false, capture: true });
	container.addEventListener('gesturestart', onGestureStart, { passive: false });
	container.addEventListener('gesturechange', onGestureChange, { passive: false });
	container.addEventListener('gestureend', onGestureEnd, { passive: false });

	return () => {
		if (pinchRafId !== 0) cancelAnimationFrame(pinchRafId);
		lastAnchorEvent = null;
		container.removeEventListener('wheel', onWheel, { capture: true });
		container.removeEventListener('gesturestart', onGestureStart);
		container.removeEventListener('gesturechange', onGestureChange);
		container.removeEventListener('gestureend', onGestureEnd);
	};
}
