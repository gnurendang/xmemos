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

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_EDITOR_MIN_HEIGHT,
	DEFAULT_EDITOR_MIN_WIDTH,
	EDITOR_VIEWPORT_MARGIN,
	EDITOR_WINDOW_STORAGE_KEY,
	clampEditorBounds,
	computeResizedBounds,
	getDefaultEditorBounds,
	loadEditorWindowPrefs,
	saveEditorWindowPrefs,
	type EditorWindowBounds
} from './editor-window.ts';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('getDefaultEditorBounds', () => {
	it('returns centered write/preview bounds capped at 960x780', () => {
		const bounds = getDefaultEditorBounds(1440, 900, 'write');
		expect(bounds).toEqual({
			x: 240,
			y: 72,
			width: 960,
			height: 756,
			maximized: false
		});

		const preview = getDefaultEditorBounds(1440, 900, 'preview');
		expect(preview).toEqual(bounds);
	});

	it('returns wider centered split bounds capped at 1280x840', () => {
		const bounds = getDefaultEditorBounds(1600, 1080, 'split');
		expect(bounds).toEqual({
			x: 160,
			y: 120,
			width: 1280,
			height: 840,
			maximized: false
		});
	});

	it('scales proportionally on smaller desktop viewports with 16px margin', () => {
		const bounds = getDefaultEditorBounds(800, 600, 'write');
		expect(bounds.width).toBe(720);
		expect(bounds.height).toBe(504);
		expect(bounds.x).toBe(40);
		expect(bounds.y).toBe(48);
		expect(bounds.maximized).toBe(false);
	});
});

describe('clampEditorBounds', () => {
	it('clamps oversized dimensions and out-of-bounds positions into viewport margin', () => {
		const clamped = clampEditorBounds(
			{ x: -100, y: 900, width: 2000, height: 1500, maximized: false },
			1280,
			800
		);
		expect(clamped).toEqual({
			x: EDITOR_VIEWPORT_MARGIN,
			y: EDITOR_VIEWPORT_MARGIN,
			width: 1280 - EDITOR_VIEWPORT_MARGIN * 2,
			height: 800 - EDITOR_VIEWPORT_MARGIN * 2,
			maximized: false
		});
	});

	it('enforces minimum size when viewport is large enough', () => {
		const clamped = clampEditorBounds(
			{ x: 100, y: 100, width: 200, height: 150, maximized: true },
			1280,
			800
		);
		expect(clamped.width).toBe(DEFAULT_EDITOR_MIN_WIDTH);
		expect(clamped.height).toBe(DEFAULT_EDITOR_MIN_HEIGHT);
		expect(clamped.x).toBe(100);
		expect(clamped.y).toBe(100);
		expect(clamped.maximized).toBe(true);
	});
});

describe('computeResizedBounds', () => {
	const vw = 1440;
	const vh = 900;
	const start: EditorWindowBounds = {
		x: 240,
		y: 120,
		width: 800,
		height: 600,
		maximized: false
	};

	it('resizes e/s without moving top-left origin', () => {
		const e = computeResizedBounds(start, 'e', 100, 50, vw, vh);
		expect(e).toEqual({ x: 240, y: 120, width: 900, height: 600, maximized: false });

		const s = computeResizedBounds(start, 's', 50, 80, vw, vh);
		expect(s).toEqual({ x: 240, y: 120, width: 800, height: 680, maximized: false });
	});

	it('resizes w/n while keeping opposite edges pinned', () => {
		const w = computeResizedBounds(start, 'w', -100, 0, vw, vh);
		expect(w.x + w.width).toBe(start.x + start.width);
		expect(w).toEqual({ x: 140, y: 120, width: 900, height: 600, maximized: false });

		const n = computeResizedBounds(start, 'n', 0, 60, vw, vh);
		expect(n.y + n.height).toBe(start.y + start.height);
		expect(n).toEqual({ x: 240, y: 180, width: 800, height: 540, maximized: false });
	});

	it('resizes all 4 corners while keeping opposite corners pinned', () => {
		const ne = computeResizedBounds(start, 'ne', 120, -40, vw, vh);
		expect(ne.x).toBe(start.x);
		expect(ne.y + ne.height).toBe(start.y + start.height);
		expect(ne).toEqual({ x: 240, y: 80, width: 920, height: 640, maximized: false });

		const nw = computeResizedBounds(start, 'nw', -60, -50, vw, vh);
		expect(nw.x + nw.width).toBe(start.x + start.width);
		expect(nw.y + nw.height).toBe(start.y + start.height);
		expect(nw).toEqual({ x: 180, y: 70, width: 860, height: 650, maximized: false });

		const se = computeResizedBounds(start, 'se', 80, 70, vw, vh);
		expect(se.x).toBe(start.x);
		expect(se.y).toBe(start.y);
		expect(se).toEqual({ x: 240, y: 120, width: 880, height: 670, maximized: false });

		const sw = computeResizedBounds(start, 'sw', 40, -50, vw, vh);
		expect(sw.x + sw.width).toBe(start.x + start.width);
		expect(sw.y).toBe(start.y);
		expect(sw).toEqual({ x: 280, y: 120, width: 760, height: 550, maximized: false });
	});

	it('clamps to min size and viewport margin without drifting pinned edges', () => {
		const minW = computeResizedBounds(start, 'w', 500, 0, vw, vh);
		expect(minW.width).toBe(DEFAULT_EDITOR_MIN_WIDTH);
		expect(minW.x + minW.width).toBe(start.x + start.width);

		const minN = computeResizedBounds(start, 'n', 0, 500, vw, vh);
		expect(minN.height).toBe(DEFAULT_EDITOR_MIN_HEIGHT);
		expect(minN.y + minN.height).toBe(start.y + start.height);

		const maxE = computeResizedBounds(start, 'e', 2000, 0, vw, vh);
		expect(maxE.x).toBe(start.x);
		expect(maxE.x + maxE.width).toBe(vw - EDITOR_VIEWPORT_MARGIN);

		const maxW = computeResizedBounds(start, 'w', -2000, 0, vw, vh);
		expect(maxW.x).toBe(EDITOR_VIEWPORT_MARGIN);
		expect(maxW.x + maxW.width).toBe(start.x + start.width);

		const maxS = computeResizedBounds(start, 's', 0, 2000, vw, vh);
		expect(maxS.y).toBe(start.y);
		expect(maxS.y + maxS.height).toBe(vh - EDITOR_VIEWPORT_MARGIN);

		const maxN = computeResizedBounds(start, 'n', 0, -2000, vw, vh);
		expect(maxN.y).toBe(EDITOR_VIEWPORT_MARGIN);
		expect(maxN.y + maxN.height).toBe(start.y + start.height);
	});
});

describe('editor window prefs persistence', () => {
	it('saves and loads valid prefs and ignores corrupt payloads', () => {
		const store = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => {
				store.set(key, value);
			}
		});

		const prefs: EditorWindowBounds = {
			x: 120,
			y: 80,
			width: 900,
			height: 640,
			maximized: false
		};
		saveEditorWindowPrefs(prefs);
		expect(loadEditorWindowPrefs()).toEqual(prefs);

		store.set(EDITOR_WINDOW_STORAGE_KEY, '{broken json');
		expect(loadEditorWindowPrefs()).toBeNull();

		store.set(
			EDITOR_WINDOW_STORAGE_KEY,
			JSON.stringify({ x: 0, y: 0, width: -10, height: 500, maximized: false })
		);
		expect(loadEditorWindowPrefs()).toBeNull();
	});

	it('returns null safely when localStorage is unavailable', () => {
		vi.stubGlobal('localStorage', undefined);
		expect(loadEditorWindowPrefs()).toBeNull();
		expect(() =>
			saveEditorWindowPrefs({ x: 16, y: 16, width: 640, height: 480, maximized: false })
		).not.toThrow();
	});
});
