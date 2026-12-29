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

import { describe, expect, it } from 'vitest';
import { buildMemoShortcutMeta, isValidStickyColor, STICKY_COLOR_OPTIONS } from './shortcut';

describe('buildMemoShortcutMeta', () => {
	it('extracts a clean title and preview from Markdown memos', () => {
		const meta = buildMemoShortcutMeta(
			'# Project Roadmap\n- [x] Ship Liquid Glass icons\n- [ ] Test desktop shortcuts'
		);
		expect(meta.title).toBe('Project Roadmap');
		expect(meta.preview).not.toContain('Project Roadmap');
		expect(meta.preview).toContain('Ship Liquid Glass icons');
		expect(meta.preview).toContain('Test desktop shortcuts');
		expect(meta.preview.length).toBeLessThanOrEqual(120);
	});

	it('falls back cleanly on empty and whitespace-only memos', () => {
		expect(buildMemoShortcutMeta('')).toEqual({
			title: 'Xmemos Memo',
			preview: ''
		});
		expect(buildMemoShortcutMeta('   \n\t  ')).toEqual({
			title: 'Xmemos Memo',
			preview: ''
		});
		expect(buildMemoShortcutMeta('\n\n   \r\n')).toEqual({
			title: 'Xmemos Memo',
			preview: ''
		});
	});

	it('handles short single-line memos and truncates long titles', () => {
		expect(buildMemoShortcutMeta('Short note')).toEqual({
			title: 'Short note',
			preview: ''
		});
		const longMeta = buildMemoShortcutMeta('A'.repeat(80));
		expect(longMeta.title.length).toBeLessThanOrEqual(48);
		expect(longMeta.title.endsWith('...')).toBe(true);
		expect(longMeta.preview).toBe('A'.repeat(80));
	});

	it('truncates single-line memos longer than 360 characters in preview', () => {
		const longSingleLine = 'B'.repeat(420);
		const meta = buildMemoShortcutMeta(longSingleLine);
		expect(meta.title).toBe(`${'B'.repeat(45)}...`);
		expect(meta.title.length).toBeLessThanOrEqual(48);
		expect(meta.preview.length).toBeLessThanOrEqual(360);
		expect(meta.preview.endsWith('...')).toBe(true);
		expect(meta.preview).toBe(`${'B'.repeat(357)}...`);
	});

	it('truncates multi-line memos whose body exceeds 360 characters in preview', () => {
		const longBodyLine1 = 'C'.repeat(200);
		const longBodyLine2 = 'D'.repeat(200);
		const meta = buildMemoShortcutMeta(`# Release Notes\n${longBodyLine1}\n${longBodyLine2}`);
		expect(meta.title).toBe('Release Notes');
		expect(meta.preview.length).toBeLessThanOrEqual(360);
		expect(meta.preview.endsWith('...')).toBe(true);
		expect(meta.preview).not.toContain('Release Notes');
	});
});

describe('sticky note color palette helpers', () => {
	it('exposes all 6 Desktop/Android Sticky Note colors and validates ids', () => {
		expect(STICKY_COLOR_OPTIONS.map((o) => o.id)).toEqual([
			'yellow',
			'blue',
			'green',
			'pink',
			'purple',
			'slate'
		]);
		expect(isValidStickyColor('yellow')).toBe(true);
		expect(isValidStickyColor('pink')).toBe(true);
		expect(isValidStickyColor('invalid')).toBe(false);
		expect(isValidStickyColor(null)).toBe(false);
	});
});
