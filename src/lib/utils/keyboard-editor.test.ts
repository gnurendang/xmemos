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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeKeyboardViewportMetrics } from './keyboard-math';

const ROOT = resolve(__dirname, '../../..');
const KT_PLUGIN = resolve(
	ROOT,
	'plugins/tauri-plugin-xmemos-storage/android/src/main/java/org/xmemos/storage/XmemosStoragePlugin.kt'
);
const APP_HTML = resolve(ROOT, 'src/app.html');
const APP_CSS = resolve(ROOT, 'src/app.css');
const MEMO_EDITOR = resolve(ROOT, 'src/lib/components/memo/MemoEditor.svelte');

describe('computeKeyboardViewportMetrics (zero double-offset across all platforms)', () => {
	it('shrinks viewportHeight via native Android IME height when edge-to-edge WebView does not resize visualViewport', () => {
		const m = computeKeyboardViewportMetrics({
			innerHeight: 880,
			closedInnerHeight: 880,
			vvHeight: 880,
			vvOffsetTop: 0,
			nativeImeVisible: true,
			nativeImeHeightDp: 340
		});
		expect(m.open).toBe(true);
		expect(m.inset).toBe(340);
		expect(m.viewportHeight).toBe(540);
		expect(m.viewportOffsetTop).toBe(0);
	});

	it('does NOT double-shrink when Android WebView M139+ already shrinks visualViewport.height', () => {
		const m = computeKeyboardViewportMetrics({
			innerHeight: 880,
			closedInnerHeight: 880,
			vvHeight: 540,
			vvOffsetTop: 0,
			nativeImeVisible: true,
			nativeImeHeightDp: 340
		});
		expect(m.open).toBe(true);
		expect(m.inset).toBe(340);
		expect(m.viewportHeight).toBe(540);
	});

	it('does NOT double-shrink when Android adjustResize already shrinks window.innerHeight', () => {
		const m = computeKeyboardViewportMetrics({
			innerHeight: 540,
			closedInnerHeight: 880,
			vvHeight: 540,
			vvOffsetTop: 0,
			nativeImeVisible: true,
			nativeImeHeightDp: 340
		});
		expect(m.open).toBe(true);
		expect(m.inset).toBe(0);
		expect(m.viewportHeight).toBe(540);
	});

	it('tracks iOS Safari visualViewport height and offsetTop when native Android IME is absent', () => {
		const m = computeKeyboardViewportMetrics({
			innerHeight: 844,
			closedInnerHeight: 844,
			vvHeight: 500,
			vvOffsetTop: 24,
			nativeImeVisible: false,
			nativeImeHeightDp: 0
		});
		expect(m.open).toBe(true);
		expect(m.inset).toBe(320);
		expect(m.viewportHeight).toBe(500);
		expect(m.viewportOffsetTop).toBe(24);
	});

	it('keeps full viewportHeight and open=false on desktop or closed keyboard', () => {
		const m = computeKeyboardViewportMetrics({
			innerHeight: 900,
			closedInnerHeight: 900,
			vvHeight: 900,
			vvOffsetTop: 0,
			nativeImeVisible: false,
			nativeImeHeightDp: 0
		});
		expect(m.open).toBe(false);
		expect(m.inset).toBe(0);
		expect(m.viewportHeight).toBe(900);
		expect(m.viewportOffsetTop).toBe(0);
	});
});

describe('Android IME bridge, viewport meta, and iOS-standard MemoEditor contracts', () => {
	it('XmemosStoragePlugin.kt bridges native IME height without clobbering OnApplyWindowInsetsListener', () => {
		const kt = readFileSync(KT_PLUGIN, 'utf8');
		expect(kt).not.toMatch(/setOnApplyWindowInsetsListener/);
		expect(kt).not.toContain('WindowInsetsCompat.CONSUMED');
		expect(kt).toContain('--xm-android-ime-height');
		expect(kt).toContain('__xmUpdateAndroidInsets');
		expect(kt).toContain('addOnGlobalLayoutListener');
		expect(kt).toContain('DISPATCH_MODE_CONTINUE_ON_SUBTREE');
	});

	it('src/app.html declares interactive-widget=resizes-content in viewport meta', () => {
		const html = readFileSync(APP_HTML, 'utf8');
		expect(html).toContain('interactive-widget=resizes-content');
	});

	it('src/app.css pins .xm-kb-editor-sheet with position: fixed and var(--xm-vvh) on mobile', () => {
		const css = readFileSync(APP_CSS, 'utf8');
		const mobileBlock = css.match(/@media\s*\(max-width:\s*767px\)\s*\{[\s\S]*?\.xm-kb-editor-sheet\s*\{([^}]*)\}/);
		expect(mobileBlock).not.toBeNull();
		expect(mobileBlock![1]).toContain('position: fixed');
		expect(mobileBlock![1]).toContain('height: var(--xm-vvh, 100dvh)');
	});

	it('MemoEditor.svelte follows iOS keyboard accessory UX: collapses metadata row when keyboard open, prevents toolbar focus theft, and allows textarea scrolling', () => {
		const svelte = readFileSync(MEMO_EDITOR, 'utf8');
		// Collapses secondary Visibility+Past row while keyboard is open
		expect(svelte).toMatch(/\{#if\s+!isCommentMode\s+&&\s+!keyboardState\.open\}/);
		// Prevents toolbar buttons from stealing textarea focus on mobile
		expect(svelte).toMatch(/onmousedown=\{\(e\)\s*=>\s*\{[\s\S]*?e\.preventDefault\(\)/);
		// Textarea drops rigid min-h-[180px] when keyboardState.open so it never fights the outer container
		expect(svelte).toMatch(/keyboardState\.open\s*\?\s*'min-h-0/);
	});
});
