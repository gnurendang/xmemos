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
import {
	EditorHistory,
	cycleHeading,
	detectActiveFormats,
	handleSmartEnter,
	indentSelection,
	insertCodeBlock,
	insertMathBlock,
	insertSmartLink,
	toggleInlineWrap,
	toggleLinePrefix
} from './markdown-editor.ts';

describe('toggleInlineWrap', () => {
	it('wraps and unwraps bold without double-wrapping', () => {
		const wrapped = toggleInlineWrap('hello world', 6, 11, '**');
		expect(wrapped).toEqual({ content: 'hello **world**', start: 8, end: 13 });

		const unwrapped = toggleInlineWrap(wrapped.content, wrapped.start, wrapped.end, '**');
		expect(unwrapped).toEqual({ content: 'hello world', start: 6, end: 11 });
	});

	it('disambiguates * italic from ** bold safely', () => {
		const boldWithItalic = toggleInlineWrap('**bold**', 2, 6, '*');
		expect(boldWithItalic).toEqual({ content: '***bold***', start: 3, end: 7 });

		const italicRemoved = toggleInlineWrap(
			boldWithItalic.content,
			boldWithItalic.start,
			boldWithItalic.end,
			'*'
		);
		expect(italicRemoved).toEqual({ content: '**bold**', start: 2, end: 6 });
	});

	it('disambiguates inline backtick from fenced triple backticks', () => {
		const text = '```code```';
		const wrapped = toggleInlineWrap(text, 3, 7, '`');
		expect(wrapped).toEqual({ content: '````code````', start: 4, end: 8 });
	});

	it('unwraps when selection includes markers and inserts placeholder on empty selection', () => {
		const unwrapped = toggleInlineWrap('~~strike~~', 0, 10, '~~');
		expect(unwrapped).toEqual({ content: 'strike', start: 0, end: 6 });

		const empty = toggleInlineWrap('hi ', 3, 3, '**', 'bold');
		expect(empty).toEqual({ content: 'hi **bold**', start: 5, end: 9 });
	});
});

describe('cycleHeading', () => {
	it('cycles plain -> # -> ## -> ### -> plain', () => {
		const h1 = cycleHeading('Title', 5, 5);
		expect(h1.content).toBe('# Title');
		const h2 = cycleHeading(h1.content, h1.start, h1.end);
		expect(h2.content).toBe('## Title');
		const h3 = cycleHeading(h2.content, h2.start, h2.end);
		expect(h3.content).toBe('### Title');
		const plain = cycleHeading(h3.content, h3.start, h3.end);
		expect(plain.content).toBe('Title');
	});
});

describe('toggleLinePrefix', () => {
	it('toggles multi-line checklists and recognizes completed [x]/[X] items', () => {
		const checked = '- [x] Done\n  - [X] Nested done';
		const off = toggleLinePrefix(checked, 0, checked.length, 'checklist');
		expect(off.content).toBe('Done\n  Nested done');

		const on = toggleLinePrefix(off.content, 0, off.content.length, 'checklist');
		expect(on.content).toBe('- [ ] Done\n  - [ ] Nested done');
	});

	it('auto-numbers ordered lists and switches between bullet/ordered cleanly', () => {
		const text = '- alpha\n- beta\n- gamma';
		const ordered = toggleLinePrefix(text, 0, text.length, 'ordered');
		expect(ordered.content).toBe('1. alpha\n2. beta\n3. gamma');

		const stripped = toggleLinePrefix(ordered.content, 0, ordered.content.length, 'ordered');
		expect(stripped.content).toBe('alpha\nbeta\ngamma');
	});

	it('toggles blockquotes across multiple lines', () => {
		const quoted = toggleLinePrefix('a\nb', 0, 3, 'quote');
		expect(quoted.content).toBe('> a\n> b');
		const unquoted = toggleLinePrefix(quoted.content, 0, quoted.content.length, 'quote');
		expect(unquoted.content).toBe('a\nb');
	});
});

describe('handleSmartEnter', () => {
	it('continues checklists (including checked [x]), numbered lists, bullets, and quotes', () => {
		const cl = handleSmartEnter('- [x] Done task', 15, 15);
		expect(cl).toEqual({ content: '- [x] Done task\n- [ ] ', start: 22, end: 22 });

		const ord = handleSmartEnter('  2. Second', 11, 11);
		expect(ord).toEqual({ content: '  2. Second\n  3. ', start: 17, end: 17 });

		const crlf = handleSmartEnter('- one\r\n- two', 12, 12);
		expect(crlf).toEqual({ content: '- one\r\n- two\r\n- ', start: 16, end: 16 });
	});

	it('exits list cleanly when pressing Enter on an empty item', () => {
		expect(handleSmartEnter('- [ ] ', 6, 6)).toEqual({ content: '', start: 0, end: 0 });
		expect(handleSmartEnter('- [ ]', 5, 5)).toEqual({ content: '', start: 0, end: 0 });
		expect(handleSmartEnter('1. ', 3, 3)).toEqual({ content: '', start: 0, end: 0 });
		expect(handleSmartEnter('> ', 2, 2)).toEqual({ content: '', start: 0, end: 0 });
		expect(handleSmartEnter('plain text', 10, 10)).toBeNull();
	});
});

describe('indentSelection', () => {
	it('indents and outdents multi-line selections accurately', () => {
		const indented = indentSelection('line1\nline2', 0, 11, false);
		expect(indented).toEqual({ content: '  line1\n  line2', start: 2, end: 15 });

		const outdented = indentSelection(indented.content, indented.start, indented.end, true);
		expect(outdented).toEqual({ content: 'line1\nline2', start: 0, end: 11 });
	});
});

describe('insertSmartLink, insertCodeBlock, insertMathBlock', () => {
	it('detects URL selections vs text selections for smart links', () => {
		const url = insertSmartLink('visit https://usememos.com now', 6, 26);
		expect(url.content).toBe('visit [link](https://usememos.com) now');
		expect(url.content.slice(url.start, url.end)).toBe('link');

		const label = insertSmartLink('Memos', 0, 5);
		expect(label.content).toBe('[Memos](https://)');
		expect(label.content.slice(label.start, label.end)).toBe('https://');
	});

	it('inserts fenced code and KaTeX math blocks around selection', () => {
		const code = insertCodeBlock('const x = 1;', 0, 12);
		expect(code.content).toBe('```\nconst x = 1;\n```');
		expect(code.content.slice(code.start, code.end)).toBe('const x = 1;');

		const math = insertMathBlock('E = mc^2', 0, 8);
		expect(math.content).toBe('$$\nE = mc^2\n$$');
		expect(math.content.slice(math.start, math.end)).toBe('E = mc^2');
	});
});

describe('detectActiveFormats', () => {
	it('detects inline formats and block prefixes at cursor', () => {
		const fmt = detectActiveFormats('## **bold** and `code`', 6, 6);
		expect(fmt.headingLevel).toBe(2);
		expect(fmt.bold).toBe(true);
		expect(fmt.italic).toBe(false);
		expect(fmt.code).toBe(false);

		const clFmt = detectActiveFormats('- [x] ~~done~~', 10, 10);
		expect(clFmt.checklist).toBe(true);
		expect(clFmt.bulletList).toBe(false);
		expect(clFmt.strikethrough).toBe(true);
	});
});

describe('EditorHistory', () => {
	it('tracks undo/redo, deduplicates consecutive states, and enforces maxSize', () => {
		const h = new EditorHistory({ content: '', start: 0, end: 0 }, 3);
		expect(h.canUndo).toBe(false);
		expect(h.canRedo).toBe(false);

		h.push({ content: 'a', start: 1, end: 1 });
		h.push({ content: 'a', start: 1, end: 1 }); // duplicate ignored
		h.push({ content: 'ab', start: 2, end: 2 });
		h.push({ content: 'abc', start: 3, end: 3 }); // evicts '' due to maxSize=3

		expect(h.canUndo).toBe(true);
		expect(h.undo()).toEqual({ content: 'ab', start: 2, end: 2 });
		expect(h.undo()).toEqual({ content: 'a', start: 1, end: 1 });
		expect(h.undo()).toBeNull();
		expect(h.canRedo).toBe(true);
		expect(h.redo()).toEqual({ content: 'ab', start: 2, end: 2 });
	});
});

describe('10,000-line editor performance & bounded history', () => {
	it('runs detectActiveFormats on a 10,000-line document in under 20ms', () => {
		const lines = Array.from({ length: 10_000 }, (_, i) => `- [ ] Task item number ${i + 1}`);
		const bigDoc = lines.join('\n');
		const midOffset = Math.floor(bigDoc.length / 2);

		const t0 = performance.now();
		const active = detectActiveFormats(bigDoc, midOffset, midOffset);
		const elapsed = performance.now() - t0;

		expect(active.checklist).toBe(true);
		expect(elapsed).toBeLessThan(20);
	});

	it('evicts old EditorHistory snapshots under 4MB byte budget while keeping at least 5 entries', () => {
		const chunk = 'a'.repeat(500_000);
		const history = new EditorHistory({ content: chunk, start: 0, end: 0 }, 100);
		for (let i = 1; i <= 20; i += 1) {
			history.push({ content: `${chunk}${i}`, start: i, end: i });
		}
		let undoSteps = 0;
		while (history.undo() !== null) {
			undoSteps += 1;
		}
		// Kept <= 8 entries (~4MB) and >= 4 undo steps (5 total entries)
		expect(undoSteps).toBeGreaterThanOrEqual(4);
		expect(undoSteps).toBeLessThan(10);
	});
});
