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

const ROOT = resolve(process.cwd());
const KOTLIN_PLUGIN = resolve(
	ROOT,
	'plugins/tauri-plugin-xmemos-storage/android/src/main/java/org/xmemos/storage/XmemosStoragePlugin.kt'
);
const APP_CSS = resolve(ROOT, 'src/app.css');

describe('Android Edge-to-Edge WindowInsets & Konsta UI Safe-Area Bridge', () => {
	const kotlinSrc = readFileSync(KOTLIN_PLUGIN, 'utf8');
	const cssSrc = readFileSync(APP_CSS, 'utf8');

	it('never attaches ViewCompat.setOnApplyWindowInsetsListener directly to webView (clobbers Chromium env(safe-area-inset-*))', () => {
		expect(kotlinSrc).not.toMatch(/setOnApplyWindowInsetsListener\s*\(\s*webView\b/);
		expect(kotlinSrc).not.toMatch(/webView\.setOnApplyWindowInsetsListener\s*\(/);
		expect(kotlinSrc).not.toContain('WindowInsetsCompat.CONSUMED');
	});

	it('uses read-only ViewCompat.getRootWindowInsets and non-clobbering addOnLayoutChangeListener in XmemosStoragePlugin.kt', () => {
		expect(kotlinSrc).toContain('ViewCompat.getRootWindowInsets(');
		expect(kotlinSrc).toContain('addOnLayoutChangeListener');
		expect(kotlinSrc).toContain('WindowInsetsCompat.Type.systemBars()');
		expect(kotlinSrc).toContain('WindowInsetsCompat.Type.displayCutout()');
		expect(kotlinSrc).toContain('WindowInsetsCompat.Type.ime()');
		expect(kotlinSrc).toContain('--xm-android-inset-top');
		expect(kotlinSrc).toContain('--xm-android-inset-bottom');
	});

	it('unifies --xm-safe-* with max(env(), var(--xm-android-inset-*)) and bridges Konsta UI .k-app.safe-areas tokens', () => {
		expect(cssSrc).toContain(
			'--xm-safe-top: max(env(safe-area-inset-top, 0px), var(--xm-android-inset-top, 0px));'
		);
		expect(cssSrc).toContain(
			'--xm-safe-bottom: max(env(safe-area-inset-bottom, 0px), var(--xm-android-inset-bottom, 0px));'
		);
		expect(cssSrc).toContain(
			'--xm-safe-left: max(env(safe-area-inset-left, 0px), var(--xm-android-inset-left, 0px));'
		);
		expect(cssSrc).toContain(
			'--xm-safe-right: max(env(safe-area-inset-right, 0px), var(--xm-android-inset-right, 0px));'
		);

		// Konsta UI v5 <Navbar> uses var(--k-safe-area-top); must bridge to --xm-safe-*
		expect(cssSrc).toMatch(/\.k-app\.safe-areas[\s\S]*?--k-safe-area-top:\s*var\(--xm-safe-top/);
		expect(cssSrc).toMatch(/\.k-app\.safe-areas[\s\S]*?--k-safe-area-bottom:\s*var\(--xm-safe-bottom/);
		expect(cssSrc).toMatch(/\.k-app\.safe-areas[\s\S]*?--k-safe-area-left:\s*var\(--xm-safe-left/);
		expect(cssSrc).toMatch(/\.k-app\.safe-areas[\s\S]*?--k-safe-area-right:\s*var\(--xm-safe-right/);
	});

	it('zeroes only --xm-safe-bottom when keyboard is open without zeroing --xm-safe-top', () => {
		const kbBlock = cssSrc.match(/html\.xm-kb-open\s*\{([^}]*)\}/);
		expect(kbBlock).not.toBeNull();
		expect(kbBlock?.[1]).toContain('--xm-safe-bottom: 0px');
		expect(kbBlock?.[1]).not.toContain('--xm-safe-top');
	});
});
