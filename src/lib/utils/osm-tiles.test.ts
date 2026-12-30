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
import { describe, expect, it, vi } from 'vitest';
import {
	createOfflineFallbackDataUrl,
	createOfflineOsmTileLayer,
	OSM_TILE_CACHE_NAME,
	OSM_TILE_URL,
	pruneTileCache
} from '#lib/utils/osm-tiles.ts';

describe('osm-tiles', () => {
	it('uses canonical HTTPS OpenStreetMap tile URL and stable cache name', () => {
		expect(OSM_TILE_URL).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
		expect(OSM_TILE_CACHE_NAME).toBe('xmemos-osm-tiles-v1');
	});

	it('generates legible light and dark offline SVG grid fallback data URLs', () => {
		const light = createOfflineFallbackDataUrl(false);
		const dark = createOfflineFallbackDataUrl(true);

		expect(light.startsWith('data:image/svg+xml;utf8,')).toBe(true);
		expect(dark.startsWith('data:image/svg+xml;utf8,')).toBe(true);
		expect(light).toContain('<svg');
		expect(dark).toContain('<svg');
		expect(light).not.toBe(dark);
		expect(dark).toContain('M0 64H256');
	});

	it('pruneTileCache evicts oldest entries above maxEntries and returns evicted count', async () => {
		const store = ['t1', 't2', 't3', 't4', 't5'].map((id) => ({ url: `https://example.com/${id}.png` }));
		const deleted: string[] = [];
		const mockCache = {
			keys: vi.fn(async () => [...store] as unknown as readonly Request[]),
			delete: vi.fn(async (req: RequestInfo | URL) => {
				const url = typeof req === 'object' && 'url' in req ? req.url : String(req);
				deleted.push(url);
				const idx = store.findIndex((item) => item.url === url);
				if (idx >= 0) {
					store.splice(idx, 1);
					return true;
				}
				return false;
			})
		} as unknown as Cache;

		const evicted = await pruneTileCache(mockCache, 3);
		expect(evicted).toBe(2);
		expect(deleted).toEqual(['https://example.com/t1.png', 'https://example.com/t2.png']);
		expect(store.map((i) => i.url)).toEqual([
			'https://example.com/t3.png',
			'https://example.com/t4.png',
			'https://example.com/t5.png'
		]);
	});

	it('pruneTileCache is a no-op when entries are within maxEntries', async () => {
		const mockCache = {
			keys: vi.fn(async () => [{ url: 'https://example.com/t1.png' }] as unknown as readonly Request[]),
			delete: vi.fn(async () => true)
		} as unknown as Cache;

		const evicted = await pruneTileCache(mockCache, 400);
		expect(evicted).toBe(0);
		expect(mockCache.delete).not.toHaveBeenCalled();
	});

	it('createOfflineOsmTileLayer with offlineOnly returns transparent tile immediately with 0 fetches', () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(vi.fn());
		const origDocument = globalThis.document;
		const createdImg = {
			alt: '',
			decoding: '',
			src: '',
			setAttribute: vi.fn()
		};
		vi.stubGlobal('document', {
			createElement: vi.fn(() => createdImg)
		});

		try {
			let capturedOpts: LeafletNS.TileLayerOptions | undefined;
			const mockLeaflet = {
				TileLayer: {
					prototype: { onRemove: vi.fn() },
					extend(proto: Record<string, unknown>) {
						return class {
							on = vi.fn();
							constructor(_url: string, opts: LeafletNS.TileLayerOptions) {
								capturedOpts = opts;
								Object.assign(this, proto);
							}
							getTileUrl() {
								return 'https://tile.openstreetmap.org/2/1/1.png';
							}
						};
					}
				}
			} as unknown as typeof LeafletNS;

			const layer = createOfflineOsmTileLayer(mockLeaflet, () => false, undefined, {
				offlineOnly: true
			});

			expect(capturedOpts?.maxZoom).toBe(19);
			expect(capturedOpts?.updateWhenIdle).toBe(true);
			expect(capturedOpts?.updateWhenZooming).toBe(false);
			expect(capturedOpts?.keepBuffer).toBe(1);
			expect(capturedOpts?.noWrap).toBe(true);
			expect(capturedOpts?.className).toBe('xm-osm-online-tiles');
			expect(capturedOpts?.crossOrigin).toBe('anonymous');

			const done = vi.fn();
			const tile = (
				layer as unknown as {
					createTile: (c: LeafletNS.Coords, d: LeafletNS.DoneCallback) => HTMLElement;
				}
			).createTile({ x: 1, y: 1, z: 2 } as LeafletNS.Coords, done);

			expect(tile).toBe(createdImg);
			expect(createdImg.src.startsWith('data:image/gif;base64,')).toBe(true);
			expect(done).toHaveBeenCalledWith(undefined, createdImg);
			expect(fetchSpy).not.toHaveBeenCalled();
		} finally {
			fetchSpy.mockRestore();
			vi.stubGlobal('document', origDocument);
		}
	});

	it('fires onOnlineUnavailable after 3 consecutive cache-miss failures and resets on cache hit', async () => {
		const origDocument = globalThis.document;
		const origCaches = globalThis.caches;
		const origUrl = globalThis.URL;
		const origNavigator = globalThis.navigator;

		const createdImages: Array<{
			alt: string;
			decoding: string;
			crossOrigin: string;
			referrerPolicy: string;
			src: string;
			onload: (() => void) | null;
			onerror: (() => void) | null;
			setAttribute: ReturnType<typeof vi.fn>;
		}> = [];

		vi.stubGlobal('document', {
			createElement: vi.fn(() => {
				const img = {
					alt: '',
					decoding: '',
					crossOrigin: '',
					referrerPolicy: '',
					src: '',
					onload: null as (() => void) | null,
					onerror: null as (() => void) | null,
					setAttribute: vi.fn()
				};
				createdImages.push(img);
				return img;
			})
		});

		const cacheStore = new Map<string, Response>();
		const mockCache = {
			match: vi.fn(async (url: string) => cacheStore.get(url)),
			put: vi.fn(async () => {}),
			keys: vi.fn(async () => []),
			delete: vi.fn(async () => false)
		} as unknown as Cache;

		vi.stubGlobal('caches', {
			open: vi.fn(async () => mockCache)
		});

		vi.stubGlobal('URL', {
			createObjectURL: vi.fn(() => 'blob:mock-tile'),
			revokeObjectURL: vi.fn()
		});

		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
		const onOnlineUnavailable = vi.fn();

		try {
			const mockLeaflet = {
				TileLayer: {
					prototype: { onRemove: vi.fn() },
					extend(proto: Record<string, unknown>) {
						return class {
							on = vi.fn();
							constructor(_url: string, _opts: LeafletNS.TileLayerOptions) {
								Object.assign(this, proto);
							}
							getTileUrl(coords: LeafletNS.Coords) {
								return `https://tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
							}
						};
					}
				}
			} as unknown as typeof LeafletNS;

			const layer = createOfflineOsmTileLayer(mockLeaflet, () => false, undefined, {
				onOnlineUnavailable
			}) as unknown as {
				createTile: (c: LeafletNS.Coords, d: LeafletNS.DoneCallback) => HTMLElement;
			};

			const flushAsync = async () => {
				await Promise.resolve();
				await Promise.resolve();
				await Promise.resolve();
				await new Promise((r) => setTimeout(r, 0));
			};

			// First: 2 cache misses fail -> should NOT fire yet
			layer.createTile({ x: 1, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			expect(onOnlineUnavailable).not.toHaveBeenCalled();

			layer.createTile({ x: 2, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			expect(onOnlineUnavailable).not.toHaveBeenCalled();

			// Cache hit resets counter and MUST NOT trigger circuit breaker (even if offline)
			const cachedUrl = 'https://tile.openstreetmap.org/2/3/1.png';
			cacheStore.set(cachedUrl, {
				blob: async () => new Blob(['png'])
			} as unknown as Response);
			vi.stubGlobal('navigator', { onLine: false });

			layer.createTile({ x: 3, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			createdImages[createdImages.length - 1]?.onload?.();
			expect(onOnlineUnavailable).not.toHaveBeenCalled();

			// Now 3 consecutive cache-miss failures while offline -> MUST fire on 3rd
			layer.createTile({ x: 4, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			layer.createTile({ x: 5, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			expect(onOnlineUnavailable).not.toHaveBeenCalled();

			layer.createTile({ x: 6, y: 1, z: 2 } as LeafletNS.Coords, vi.fn());
			await flushAsync();
			expect(onOnlineUnavailable).toHaveBeenCalledTimes(1);
		} finally {
			fetchSpy.mockRestore();
			vi.stubGlobal('document', origDocument);
			vi.stubGlobal('caches', origCaches);
			vi.stubGlobal('URL', origUrl);
			vi.stubGlobal('navigator', origNavigator);
		}
	});
});
