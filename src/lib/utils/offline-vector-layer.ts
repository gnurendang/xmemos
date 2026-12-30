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
import {
	OFFLINE_CITIES,
	OFFLINE_CONTINENT_LABELS,
	OFFLINE_LANDMASSES,
	OFFLINE_OCEAN_LABELS
} from '#lib/utils/offline-world-data.ts';

const TILE_SIZE = 256;

type BBox = readonly [minLon: number, maxLon: number, minLat: number, maxLat: number];

interface IndexedLandmass {
	ring: readonly (readonly [number, number])[];
	bbox: BBox;
}

interface AtlasPalette {
	ocean: string;
	shelf: string;
	land: string;
	landContour: string;
	coastline: string;
	graticule: string;
	graticuleLabel: string;
	oceanLabel: string;
	oceanHalo: string;
	continentLabel: string;
	continentHalo: string;
	cityDot: string;
	cityRing: string;
	cityText: string;
	cityHalo: string;
}

const LIGHT_ATLAS: AtlasPalette = {
	ocean: '#cbe4f6',
	shelf: '#b3d5ee',
	land: '#f2efe6',
	landContour: '#e7e2d5',
	coastline: '#6d8f7d',
	graticule: 'rgba(51, 86, 117, 0.16)',
	graticuleLabel: 'rgba(51, 86, 117, 0.56)',
	oceanLabel: '#3b698a',
	oceanHalo: 'rgba(203, 228, 246, 0.72)',
	continentLabel: '#475569',
	continentHalo: 'rgba(255, 255, 255, 0.86)',
	cityDot: '#0066cc',
	cityRing: '#ffffff',
	cityText: '#0f172a',
	cityHalo: 'rgba(255, 255, 255, 0.92)'
};

const DARK_ATLAS: AtlasPalette = {
	ocean: '#bfd9ec',
	shelf: '#a7cae3',
	land: '#eae6dc',
	landContour: '#dfd9cb',
	coastline: '#5d7f6e',
	graticule: 'rgba(45, 76, 105, 0.18)',
	graticuleLabel: 'rgba(45, 76, 105, 0.58)',
	oceanLabel: '#3b698a',
	oceanHalo: 'rgba(191, 217, 236, 0.7)',
	continentLabel: '#475569',
	continentHalo: 'rgba(255, 255, 255, 0.82)',
	cityDot: '#0066cc',
	cityRing: '#ffffff',
	cityText: '#0f172a',
	cityHalo: 'rgba(255, 255, 255, 0.88)'
};

const patternCanvasCache = new Map<string, HTMLCanvasElement>();

function getLandTextureCanvas(contourColor: string): HTMLCanvasElement {
	const cached = patternCanvasCache.get(contourColor);
	if (cached) return cached;

	const tex = document.createElement('canvas');
	tex.width = 64;
	tex.height = 64;
	const tctx = tex.getContext('2d');
	if (tctx) {
		tctx.fillStyle = contourColor;
		// Subtle diagonal topographic stipple and contour ticks
		tctx.globalAlpha = 0.55;
		const dots: readonly (readonly [number, number])[] = [
			[6, 10], [18, 6], [30, 14], [46, 8], [58, 16],
			[12, 26], [24, 30], [38, 24], [52, 32], [4, 42],
			[20, 46], [34, 40], [48, 48], [10, 58], [28, 56], [44, 60], [60, 54]
		];
		for (const [dx, dy] of dots) {
			tctx.beginPath();
			tctx.arc(dx, dy, 0.9, 0, Math.PI * 2);
			tctx.fill();
		}
		tctx.strokeStyle = contourColor;
		tctx.lineWidth = 0.75;
		tctx.globalAlpha = 0.4;
		tctx.beginPath();
		tctx.moveTo(0, 18);
		tctx.quadraticCurveTo(16, 14, 32, 18);
		tctx.quadraticCurveTo(48, 22, 64, 18);
		tctx.moveTo(0, 50);
		tctx.quadraticCurveTo(16, 46, 32, 50);
		tctx.quadraticCurveTo(48, 54, 64, 50);
		tctx.stroke();
	}

	patternCanvasCache.set(contourColor, tex);
	return tex;
}

const INDEXED_LANDMASSES: readonly IndexedLandmass[] = OFFLINE_LANDMASSES.flatMap((land) => {
	const ring = land.ring;
	if (ring.length < 3) return [];
	let minLon = Infinity;
	let maxLon = -Infinity;
	let minLat = Infinity;
	let maxLat = -Infinity;
	for (let i = 0; i < ring.length; i++) {
		const pt = ring[i];
		if (!pt) continue;
		const [lon, lat] = pt;
		if (lon < minLon) minLon = lon;
		if (lon > maxLon) maxLon = lon;
		if (lat < minLat) minLat = lat;
		if (lat > maxLat) maxLat = lat;
	}
	if (!Number.isFinite(minLon)) return [];
	return [{ ring, bbox: [minLon, maxLon, minLat, maxLat] as const }];
});

const WORLD_COPIES: readonly { worldShift: number; shiftDeg: number }[] = [
	{ worldShift: -1, shiftDeg: -360 },
	{ worldShift: 0, shiftDeg: 0 },
	{ worldShift: 1, shiftDeg: 360 }
];

function lonToWorldX(lon: number, z: number): number {
	return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, z);
}

function latToWorldY(lat: number, z: number): number {
	const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
	const rad = (clamped * Math.PI) / 180;
	const n = Math.log(Math.tan(Math.PI / 4 + rad / 2));
	return ((1 - n / Math.PI) / 2) * TILE_SIZE * Math.pow(2, z);
}

function graticuleStepForZoom(z: number): number {
	if (z <= 2) return 30;
	if (z <= 4) return 15;
	if (z <= 6) return 5;
	if (z <= 9) return 1;
	if (z <= 12) return 0.25;
	return 0.05;
}

function formatLatLabel(lat: number): string {
	const rounded = Math.round(lat * 100) / 100;
	if (rounded === 0) return '0\u00B0';
	const suffix = rounded > 0 ? 'N' : 'S';
	return `${Math.abs(rounded)}\u00B0${suffix}`;
}

function formatLonLabel(lon: number): string {
	let normalized = ((lon + 180) % 360 + 360) % 360 - 180;
	const rounded = Math.round(normalized * 100) / 100;
	if (rounded === 0 || Math.abs(rounded) === 180) return `${Math.abs(rounded)}\u00B0`;
	const suffix = rounded > 0 ? 'E' : 'W';
	return `${Math.abs(rounded)}\u00B0${suffix}`;
}

function traceLandmassPath(
	ctx: CanvasRenderingContext2D,
	ring: readonly (readonly [number, number])[],
	z: number,
	originX: number,
	tileOriginY: number
): void {
	ctx.beginPath();
	for (let i = 0; i < ring.length; i++) {
		const pt = ring[i];
		if (!pt) continue;
		const [lon, lat] = pt;
		const x = lonToWorldX(lon, z) - originX;
		const y = latToWorldY(lat, z) - tileOriginY;
		if (i === 0) ctx.moveTo(x, y);
		else ctx.lineTo(x, y);
	}
	ctx.closePath();
}

function drawSpacedText(
	ctx: CanvasRenderingContext2D,
	text: string,
	centerX: number,
	centerY: number,
	letterSpacing: number,
	stroke: boolean
): void {
	const chars = Array.from(text);
	let totalWidth = 0;
	for (let i = 0; i < chars.length; i++) {
		const ch = chars[i];
		if (!ch) continue;
		totalWidth += ctx.measureText(ch).width;
		if (i < chars.length - 1) totalWidth += letterSpacing;
	}
	let cursorX = centerX - totalWidth / 2;
	ctx.textAlign = 'left';
	for (let i = 0; i < chars.length; i++) {
		const ch = chars[i];
		if (!ch) continue;
		if (stroke) ctx.strokeText(ch, cursorX, centerY);
		ctx.fillText(ch, cursorX, centerY);
		cursorX += ctx.measureText(ch).width + letterSpacing;
	}
}

/**
 * High-performance 60fps HTML5 Canvas Leaflet GridLayer that renders a bright,
 * natural cartographic offline vector atlas (ocean, shelf glow, textured landmasses,
 * ocean-first graticule with degree labels, oceans, continents, and major cities)
 * with ZERO internet dependency. Detailed online/cached OSM tiles layer transparently on top.
 */
export function createOfflineVectorTileLayer(
	leaflet: typeof LeafletNS,
	getIsDark: () => boolean
): LeafletNS.GridLayer {
	const OfflineVectorLayer = leaflet.GridLayer.extend({
		createTile(coords: LeafletNS.Coords) {
			const canvas = document.createElement('canvas');
			const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
			canvas.width = Math.round(TILE_SIZE * dpr);
			canvas.height = Math.round(TILE_SIZE * dpr);
			canvas.style.width = `${TILE_SIZE}px`;
			canvas.style.height = `${TILE_SIZE}px`;

			const ctx = canvas.getContext('2d');
			if (!ctx) return canvas;
			ctx.scale(dpr, dpr);

			const palette = getIsDark() ? DARK_ATLAS : LIGHT_ATLAS;
			const z = coords.z;
			const worldSpan = TILE_SIZE * Math.pow(2, z);
			const tileOriginX = coords.x * TILE_SIZE;
			const tileOriginY = coords.y * TILE_SIZE;

			// 1. Bright natural ocean fill (1px bleed prevents subpixel DPR rounding seams)
			ctx.fillStyle = palette.ocean;
			ctx.fillRect(-1, -1, TILE_SIZE + 2, TILE_SIZE + 2);

			// 2. Wrap offset & tile geographic bounds for fast bbox culling
			const numTiles = Math.pow(2, z);
			const wrappedTileX = ((coords.x % numTiles) + numTiles) % numTiles;
			const wrapDeltaPx = (wrappedTileX - coords.x) * TILE_SIZE;

			const minLon = (wrappedTileX / numTiles) * 360 - 180;
			const maxLon = ((wrappedTileX + 1) / numTiles) * 360 - 180;
			const yToLat = (wy: number) => {
				const n = Math.PI - (2 * Math.PI * wy) / worldSpan;
				return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
			};
			const maxLat = yToLat(tileOriginY);
			const minLat = yToLat(tileOriginY + TILE_SIZE);

			// 3. Draw ocean graticule lines BEFORE landmasses so the grid stays clean over oceans
			const step = graticuleStepForZoom(z);
			ctx.strokeStyle = palette.graticule;
			ctx.lineWidth = 0.75;

			const visibleLons: { lon: number; x: number }[] = [];
			const startLon = Math.floor(minLon / step) * step;
			for (let lon = startLon; lon <= maxLon + step; lon += step) {
				const x = lonToWorldX(lon, z) - wrappedTileX * TILE_SIZE;
				if (x >= -1 && x <= TILE_SIZE + 1) {
					ctx.beginPath();
					ctx.moveTo(x, 0);
					ctx.lineTo(x, TILE_SIZE);
					ctx.stroke();
					visibleLons.push({ lon, x });
				}
			}

			const visibleLats: { lat: number; y: number }[] = [];
			const startLat = Math.floor(minLat / step) * step;
			for (let lat = startLat; lat <= maxLat + step; lat += step) {
				if (lat < -85 || lat > 85) continue;
				const y = latToWorldY(lat, z) - tileOriginY;
				if (y >= -1 && y <= TILE_SIZE + 1) {
					ctx.beginPath();
					ctx.moveTo(0, y);
					ctx.lineTo(TILE_SIZE, y);
					ctx.stroke();
					visibleLats.push({ lat, y });
				}
			}

			// Collect intersecting landmasses once for shelf glow, fill, texture, and coastline passes
			const visibleLands: { ring: readonly (readonly [number, number])[]; originX: number }[] = [];
			for (const copy of WORLD_COPIES) {
				const originX = tileOriginX + wrapDeltaPx - copy.worldShift * worldSpan;
				for (const land of INDEXED_LANDMASSES) {
					const [bMinLon, bMaxLon, bMinLat, bMaxLat] = land.bbox;
					if (
						bMaxLon + copy.shiftDeg < minLon - 2 ||
						bMinLon + copy.shiftDeg > maxLon + 2 ||
						bMaxLat < minLat - 2 ||
						bMinLat > maxLat + 2
					) {
						continue;
					}
					visibleLands.push({ ring: land.ring, originX });
				}
			}

			// 4. Coastal shelf glow pass
			ctx.lineJoin = 'round';
			ctx.lineCap = 'round';
			ctx.strokeStyle = palette.shelf;
			ctx.lineWidth = z <= 4 ? 5.5 : 7.5;
			for (const item of visibleLands) {
				traceLandmassPath(ctx, item.ring, z, item.originX, tileOriginY);
				ctx.stroke();
			}

			// 5. Landmass base fill + subtle procedural stipple/contour texture + crisp coastline
			const landPattern = ctx.createPattern(getLandTextureCanvas(palette.landContour), 'repeat');
			ctx.fillStyle = palette.land;
			for (const item of visibleLands) {
				traceLandmassPath(ctx, item.ring, z, item.originX, tileOriginY);
				ctx.fill();
			}
			if (landPattern) {
				ctx.fillStyle = landPattern;
				for (const item of visibleLands) {
					traceLandmassPath(ctx, item.ring, z, item.originX, tileOriginY);
					ctx.fill();
				}
			}
			ctx.strokeStyle = palette.coastline;
			ctx.lineWidth = z <= 4 ? 1.35 : 1.6;
			for (const item of visibleLands) {
				traceLandmassPath(ctx, item.ring, z, item.originX, tileOriginY);
				ctx.stroke();
			}

			// 6. Readable lat/lng degree labels along tile edges/intersections at z >= 2
			if (z >= 2) {
				ctx.font = '500 9px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
				ctx.fillStyle = palette.graticuleLabel;
				ctx.textBaseline = 'top';
				ctx.textAlign = 'left';
				for (const item of visibleLons) {
					if (item.x > 6 && item.x < TILE_SIZE - 34) {
						ctx.fillText(formatLonLabel(item.lon), item.x + 3, 4);
					}
				}
				ctx.textBaseline = 'bottom';
				for (const item of visibleLats) {
					if (item.y > 18 && item.y < TILE_SIZE - 6) {
						ctx.fillText(formatLatLabel(item.lat), 4, item.y - 2);
					}
				}
			}

			// 7. Ocean labels (italic muted slate-blue)
			ctx.font = 'italic 600 10.5px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
			ctx.textBaseline = 'middle';
			ctx.lineWidth = 2.5;
			ctx.strokeStyle = palette.oceanHalo;
			ctx.fillStyle = palette.oceanLabel;
			for (const ocean of OFFLINE_OCEAN_LABELS) {
				if (z < ocean.minZoom || z > ocean.maxZoom) continue;
				const x = lonToWorldX(ocean.lng, z) - wrappedTileX * TILE_SIZE;
				const y = latToWorldY(ocean.lat, z) - tileOriginY;
				if (x < -70 || x > TILE_SIZE + 70 || y < -18 || y > TILE_SIZE + 18) continue;
				drawSpacedText(ctx, ocean.name.toUpperCase(), x, y, 1.4, true);
			}

			// 8. Continent labels (uppercase tracked with white halo)
			ctx.font = '700 10px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
			ctx.textBaseline = 'middle';
			ctx.lineWidth = 3;
			ctx.strokeStyle = palette.continentHalo;
			ctx.fillStyle = palette.continentLabel;
			for (const continent of OFFLINE_CONTINENT_LABELS) {
				if (z < continent.minZoom || z > continent.maxZoom) continue;
				const x = lonToWorldX(continent.lng, z) - wrappedTileX * TILE_SIZE;
				const y = latToWorldY(continent.lat, z) - tileOriginY;
				if (x < -80 || x > TILE_SIZE + 80 || y < -18 || y > TILE_SIZE + 18) continue;
				drawSpacedText(ctx, continent.name.toUpperCase(), x, y, 1.6, true);
			}

			// 9. Major world & SEA city dots + crisp labels
			ctx.font = '600 10px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
			ctx.textBaseline = 'middle';
			ctx.textAlign = 'left';
			for (const city of OFFLINE_CITIES) {
				if (z < city.minZoom) continue;
				const x = lonToWorldX(city.lng, z) - wrappedTileX * TILE_SIZE;
				const y = latToWorldY(city.lat, z) - tileOriginY;
				if (x < -50 || x > TILE_SIZE + 50 || y < -16 || y > TILE_SIZE + 16) continue;

				ctx.fillStyle = palette.cityRing;
				ctx.beginPath();
				ctx.arc(x, y, 3.6, 0, Math.PI * 2);
				ctx.fill();

				ctx.fillStyle = palette.cityDot;
				ctx.beginPath();
				ctx.arc(x, y, 2.3, 0, Math.PI * 2);
				ctx.fill();

				ctx.lineWidth = 3;
				ctx.strokeStyle = palette.cityHalo;
				ctx.strokeText(city.name, x + 5.5, y);
				ctx.fillStyle = palette.cityText;
				ctx.fillText(city.name, x + 5.5, y);
			}

			return canvas;
		}
	});

	return new (OfflineVectorLayer as unknown as new (
		opts: LeafletNS.GridLayerOptions
	) => LeafletNS.GridLayer)({
		tileSize: TILE_SIZE,
		minZoom: 2,
		maxZoom: 18,
		zIndex: 1,
		noWrap: true,
		updateWhenIdle: true,
		updateWhenZooming: false,
		keepBuffer: 1
	});
}
