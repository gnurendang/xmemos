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

export interface EditorSelection {
	content: string;
	start: number;
	end: number;
}

export interface ActiveFormats {
	bold: boolean;
	italic: boolean;
	strikethrough: boolean;
	code: boolean;
	headingLevel: 0 | 1 | 2 | 3;
	checklist: boolean;
	bulletList: boolean;
	orderedList: boolean;
	quote: boolean;
}

export type LinePrefixKind = 'checklist' | 'bullet' | 'ordered' | 'quote';

const INDENT_UNIT = '  ';
const DEFAULT_HISTORY_MAX_SIZE = 100;

const HEADING_RE = /^([ \t]*)(#{1,6})([ \t]+)(.*)$/;
const CHECKLIST_PREFIX_RE = /^[-*] \[[ xX]\] /;
const CHECKLIST_BARE_RE = /^[-*] \[[ xX]\]$/;
const BULLET_PREFIX_RE = /^[-*] /;
const ORDERED_PREFIX_RE = /^(\d+)\. /;
const QUOTE_PREFIX_RE = /^> ?/;
const URL_RE = /^https?:\/\//i;

interface LineParts {
	indent: string;
	body: string;
	cr: string;
}

function clampRange(content: string, start: number, end: number): { start: number; end: number } {
	const len = content.length;
	const s = Math.max(0, Math.min(len, Number.isFinite(start) ? Math.trunc(start) : 0));
	const e = Math.max(0, Math.min(len, Number.isFinite(end) ? Math.trunc(end) : s));
	return s <= e ? { start: s, end: e } : { start: e, end: s };
}

function detectEol(content: string): string {
	return content.includes('\r\n') ? '\r\n' : '\n';
}

function getLineBounds(
	content: string,
	start: number,
	end: number
): { blockStart: number; blockEnd: number } {
	const prevNl = start > 0 ? content.lastIndexOf('\n', start - 1) : -1;
	const blockStart = prevNl === -1 ? 0 : prevNl + 1;

	const searchFrom = end > start && content[end - 1] === '\n' ? end - 1 : end;
	const nextNl = content.indexOf('\n', searchFrom);
	const blockEnd = nextNl === -1 ? content.length : nextNl;

	return { blockStart, blockEnd };
}

function splitLineParts(rawLine: string): LineParts {
	const cr = rawLine.endsWith('\r') ? '\r' : '';
	const withoutCr = cr.length > 0 ? rawLine.slice(0, -1) : rawLine;
	const indentMatch = /^([ \t]*)(.*)$/.exec(withoutCr);
	const indent = indentMatch?.[1] ?? '';
	const body = indentMatch?.[2] ?? withoutCr;
	return { indent, body, cr };
}

function countCharBefore(text: string, index: number, ch: string): number {
	let count = 0;
	let i = index - 1;
	while (i >= 0 && text[i] === ch) {
		count += 1;
		i -= 1;
	}
	return count;
}

function countCharAfter(text: string, index: number, ch: string): number {
	let count = 0;
	let i = index;
	while (i < text.length && text[i] === ch) {
		count += 1;
		i += 1;
	}
	return count;
}

function countLeadingChar(text: string, ch: string): number {
	let count = 0;
	while (count < text.length && text[count] === ch) {
		count += 1;
	}
	return count;
}

function countTrailingChar(text: string, ch: string): number {
	let count = 0;
	let i = text.length - 1;
	while (i >= 0 && text[i] === ch) {
		count += 1;
		i -= 1;
	}
	return count;
}

function hasOuterMarker(content: string, start: number, end: number, marker: string): boolean {
	const len = marker.length;
	if (len === 0 || start < len || end + len > content.length) {
		return false;
	}

	if (marker === '*') {
		const left = countCharBefore(content, start, '*');
		const right = countCharAfter(content, end, '*');
		return left % 2 === 1 && right % 2 === 1;
	}

	if (marker === '**') {
		const left = countCharBefore(content, start, '*');
		const right = countCharAfter(content, end, '*');
		return left >= 2 && right >= 2;
	}

	if (marker === '`') {
		const left = countCharBefore(content, start, '`');
		const right = countCharAfter(content, end, '`');
		return left === 1 && right === 1;
	}

	return content.slice(start - len, start) === marker && content.slice(end, end + len) === marker;
}

function hasInnerMarker(selected: string, marker: string): boolean {
	const len = marker.length;
	if (len === 0 || selected.length < len * 2) {
		return false;
	}

	if (marker === '*') {
		const lead = countLeadingChar(selected, '*');
		const trail = countTrailingChar(selected, '*');
		if (lead + trail >= selected.length) {
			return false;
		}
		return lead % 2 === 1 && trail % 2 === 1;
	}

	if (marker === '**') {
		const lead = countLeadingChar(selected, '*');
		const trail = countTrailingChar(selected, '*');
		if (lead + trail >= selected.length) {
			return false;
		}
		return lead >= 2 && trail >= 2;
	}

	if (marker === '`') {
		const lead = countLeadingChar(selected, '`');
		const trail = countTrailingChar(selected, '`');
		if (lead + trail > selected.length) {
			return false;
		}
		return lead === 1 && trail === 1;
	}

	return selected.startsWith(marker) && selected.endsWith(marker);
}

export function toggleInlineWrap(
	content: string,
	start: number,
	end: number,
	marker: string,
	placeholder = ''
): EditorSelection {
	const range = clampRange(content, start, end);
	const len = marker.length;
	if (len === 0) {
		return { content, start: range.start, end: range.end };
	}

	const before = content.slice(0, range.start);
	const selected = content.slice(range.start, range.end);
	const after = content.slice(range.end);

	if (hasOuterMarker(content, range.start, range.end, marker)) {
		const nextContent =
			content.slice(0, range.start - len) + selected + content.slice(range.end + len);
		return {
			content: nextContent,
			start: range.start - len,
			end: range.end - len
		};
	}

	if (range.start !== range.end && hasInnerMarker(selected, marker)) {
		const unwrapped = selected.slice(len, selected.length - len);
		const nextContent = before + unwrapped + after;
		return {
			content: nextContent,
			start: range.start,
			end: range.start + unwrapped.length
		};
	}

	const inner = selected.length > 0 ? selected : placeholder;
	const nextContent = `${before}${marker}${inner}${marker}${after}`;
	return {
		content: nextContent,
		start: range.start + len,
		end: range.start + len + inner.length
	};
}

function getHeadingLevel(body: string): 0 | 1 | 2 | 3 {
	const match = /^(#{1,6})[ \t]+/.exec(body);
	const hashes = match?.[1];
	if (!hashes) {
		return 0;
	}
	if (hashes.length === 1) {
		return 1;
	}
	if (hashes.length === 2) {
		return 2;
	}
	if (hashes.length === 3) {
		return 3;
	}
	return 0;
}

export function cycleHeading(content: string, start: number, end: number): EditorSelection {
	const range = clampRange(content, start, end);
	const { blockStart, blockEnd } = getLineBounds(content, range.start, range.end);
	const rawLines = content.slice(blockStart, blockEnd).split('\n');

	let cursorOffset = blockStart;
	let startDelta = 0;
	let endDelta = 0;

	const updatedLines = rawLines.map((rawLine) => {
		const parts = splitLineParts(rawLine);
		const match = HEADING_RE.exec(rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine);

		let nextBody = parts.body;
		if (match) {
			const hashes = match[2] ?? '';
			const rest = match[4] ?? '';
			if (hashes.length === 1) {
				nextBody = `## ${rest}`;
			} else if (hashes.length === 2) {
				nextBody = `### ${rest}`;
			} else {
				nextBody = rest;
			}
		} else {
			nextBody = `# ${parts.body}`;
		}

		const nextLine = `${parts.indent}${nextBody}${parts.cr}`;
		const delta = nextLine.length - rawLine.length;
		const lineEnd = cursorOffset + rawLine.length;

		if (cursorOffset <= range.start) {
			startDelta += delta;
		}
		if (cursorOffset <= range.end) {
			endDelta += delta;
		}

		cursorOffset = lineEnd + 1;
		return nextLine;
	});

	const replacement = updatedLines.join('\n');
	const nextContent = content.slice(0, blockStart) + replacement + content.slice(blockEnd);

	if (range.start === range.end) {
		const pos = Math.max(blockStart, Math.min(nextContent.length, range.start + startDelta));
		return { content: nextContent, start: pos, end: pos };
	}

	const nextStart = Math.max(blockStart, Math.min(nextContent.length, range.start + startDelta));
	const nextEnd = Math.max(nextStart, Math.min(nextContent.length, range.end + endDelta));
	return { content: nextContent, start: nextStart, end: nextEnd };
}

function hasPrefixKind(body: string, kind: LinePrefixKind): boolean {
	switch (kind) {
		case 'checklist':
			return CHECKLIST_PREFIX_RE.test(body) || CHECKLIST_BARE_RE.test(body);
		case 'bullet':
			return (
				BULLET_PREFIX_RE.test(body) &&
				!CHECKLIST_PREFIX_RE.test(body) &&
				!CHECKLIST_BARE_RE.test(body)
			);
		case 'ordered':
			return ORDERED_PREFIX_RE.test(body);
		case 'quote':
			return QUOTE_PREFIX_RE.test(body);
	}
}

function stripPrefixKind(body: string, kind: LinePrefixKind): string {
	switch (kind) {
		case 'checklist':
			if (CHECKLIST_PREFIX_RE.test(body)) {
				return body.replace(CHECKLIST_PREFIX_RE, '');
			}
			if (CHECKLIST_BARE_RE.test(body)) {
				return '';
			}
			return body;
		case 'bullet':
			return body.replace(BULLET_PREFIX_RE, '');
		case 'ordered':
			return body.replace(ORDERED_PREFIX_RE, '');
		case 'quote':
			return body.replace(QUOTE_PREFIX_RE, '');
	}
}

function stripAnyListPrefix(body: string): string {
	if (CHECKLIST_PREFIX_RE.test(body)) {
		return body.replace(CHECKLIST_PREFIX_RE, '');
	}
	if (CHECKLIST_BARE_RE.test(body)) {
		return '';
	}
	if (ORDERED_PREFIX_RE.test(body)) {
		return body.replace(ORDERED_PREFIX_RE, '');
	}
	if (BULLET_PREFIX_RE.test(body)) {
		return body.replace(BULLET_PREFIX_RE, '');
	}
	return body;
}

export function toggleLinePrefix(
	content: string,
	start: number,
	end: number,
	kind: LinePrefixKind
): EditorSelection {
	const range = clampRange(content, start, end);
	const { blockStart, blockEnd } = getLineBounds(content, range.start, range.end);
	const rawLines = content.slice(blockStart, blockEnd).split('\n');

	const parsed = rawLines.map((rawLine) => splitLineParts(rawLine));
	const hasNonEmpty = parsed.some((p) => p.body.trim().length > 0);
	const targetIndices = parsed
		.map((p, idx) => (!hasNonEmpty || p.body.trim().length > 0 ? idx : -1))
		.filter((idx) => idx >= 0);

	const allHaveKind =
		targetIndices.length > 0 &&
		targetIndices.every((idx) => {
			const part = parsed[idx];
			return part ? hasPrefixKind(part.body, kind) : false;
		});

	let orderNumber = 1;
	let cursorOffset = blockStart;
	let startDelta = 0;
	let endDelta = 0;

	const updatedLines = rawLines.map((rawLine, idx) => {
		const part = parsed[idx] ?? { indent: '', body: rawLine, cr: '' };
		const isTarget = !hasNonEmpty || part.body.trim().length > 0;
		let nextBody = part.body;

		if (isTarget) {
			if (allHaveKind) {
				nextBody = stripPrefixKind(part.body, kind);
			} else if (kind === 'quote') {
				nextBody = hasPrefixKind(part.body, 'quote') ? part.body : `> ${part.body}`;
			} else {
				const base = stripAnyListPrefix(part.body);
				if (kind === 'checklist') {
					nextBody = `- [ ] ${base}`;
				} else if (kind === 'bullet') {
					nextBody = `- ${base}`;
				} else {
					nextBody = `${orderNumber}. ${base}`;
					orderNumber += 1;
				}
			}
		}

		const nextLine = `${part.indent}${nextBody}${part.cr}`;
		const delta = nextLine.length - rawLine.length;
		const lineEnd = cursorOffset + rawLine.length;

		if (cursorOffset <= range.start) {
			startDelta += delta;
		}
		if (cursorOffset <= range.end) {
			endDelta += delta;
		}

		cursorOffset = lineEnd + 1;
		return nextLine;
	});

	const replacement = updatedLines.join('\n');
	const nextContent = content.slice(0, blockStart) + replacement + content.slice(blockEnd);

	if (range.start === range.end) {
		const pos = Math.max(blockStart, Math.min(nextContent.length, range.start + startDelta));
		return { content: nextContent, start: pos, end: pos };
	}

	const nextStart = Math.max(blockStart, Math.min(nextContent.length, range.start + startDelta));
	const nextEnd = Math.max(nextStart, Math.min(nextContent.length, range.end + endDelta));
	return { content: nextContent, start: nextStart, end: nextEnd };
}

export function handleSmartEnter(
	content: string,
	start: number,
	end: number
): EditorSelection | null {
	const range = clampRange(content, start, end);
	const prevNl = range.start > 0 ? content.lastIndexOf('\n', range.start - 1) : -1;
	const lineStart = prevNl === -1 ? 0 : prevNl + 1;
	const nextNl = content.indexOf('\n', range.end);
	const lineEndRaw = nextNl === -1 ? content.length : nextNl;
	const lineEnd =
		lineEndRaw > lineStart && content[lineEndRaw - 1] === '\r' ? lineEndRaw - 1 : lineEndRaw;

	const currentLine = content.slice(lineStart, lineEnd);
	const eol = detectEol(content);

	// 1. Checklist: `- [ ] `, `- [x] `, `- [X] ` (and bare `- [ ]`, `- [x]`, `- [X]`)
	const checklistMatch = /^([ \t]*)([-*] \[[ xX]\])( )?(.*)$/.exec(currentLine);
	if (checklistMatch) {
		const indent = checklistMatch[1] ?? '';
		const space = checklistMatch[3] ?? '';
		const rest = checklistMatch[4] ?? '';
		const markerLen = indent.length + (checklistMatch[2]?.length ?? 0) + space.length;

		if (
			rest.length === 0 &&
			range.start >= lineStart + markerLen - space.length &&
			range.end === lineEnd
		) {
			const nextContent = content.slice(0, lineStart) + content.slice(lineEnd);
			return { content: nextContent, start: lineStart, end: lineStart };
		}

		const insert = `${eol}${indent}- [ ] `;
		const nextContent = content.slice(0, range.start) + insert + content.slice(range.end);
		const pos = range.start + insert.length;
		return { content: nextContent, start: pos, end: pos };
	}

	// 2. Ordered list: `1. `, `2. `, ...
	const orderedMatch = /^([ \t]*)(\d+)\.( )?(.*)$/.exec(currentLine);
	if (orderedMatch) {
		const indent = orderedMatch[1] ?? '';
		const numStr = orderedMatch[2] ?? '1';
		const space = orderedMatch[3] ?? '';
		const rest = orderedMatch[4] ?? '';
		if (space.length === 0 && rest.length > 0) {
			return null;
		}
		if (rest.length === 0 && range.end === lineEnd) {
			const nextContent = content.slice(0, lineStart) + content.slice(lineEnd);
			return { content: nextContent, start: lineStart, end: lineStart };
		}
		const nextNum = Number.parseInt(numStr, 10) + 1;
		const insert = `${eol}${indent}${nextNum}. `;
		const nextContent = content.slice(0, range.start) + insert + content.slice(range.end);
		const pos = range.start + insert.length;
		return { content: nextContent, start: pos, end: pos };
	}

	// 3. Bullet list: `- `, `* ` (and bare `-`, `*`)
	const bulletMatch = /^([ \t]*)([-*])( )?(.*)$/.exec(currentLine);
	if (bulletMatch) {
		const indent = bulletMatch[1] ?? '';
		const bulletChar = bulletMatch[2] ?? '-';
		const space = bulletMatch[3] ?? '';
		const rest = bulletMatch[4] ?? '';
		if (space.length === 0 && rest.length > 0) {
			return null;
		}
		if (rest.length === 0 && range.end === lineEnd) {
			const nextContent = content.slice(0, lineStart) + content.slice(lineEnd);
			return { content: nextContent, start: lineStart, end: lineStart };
		}
		const insert = `${eol}${indent}${bulletChar} `;
		const nextContent = content.slice(0, range.start) + insert + content.slice(range.end);
		const pos = range.start + insert.length;
		return { content: nextContent, start: pos, end: pos };
	}

	// 4. Blockquote: `> ` (and bare `>`)
	const quoteMatch = /^([ \t]*)>( )?(.*)$/.exec(currentLine);
	if (quoteMatch) {
		const indent = quoteMatch[1] ?? '';
		const rest = quoteMatch[3] ?? '';
		if (rest.length === 0 && range.end === lineEnd) {
			const nextContent = content.slice(0, lineStart) + content.slice(lineEnd);
			return { content: nextContent, start: lineStart, end: lineStart };
		}
		const insert = `${eol}${indent}> `;
		const nextContent = content.slice(0, range.start) + insert + content.slice(range.end);
		const pos = range.start + insert.length;
		return { content: nextContent, start: pos, end: pos };
	}

	return null;
}

export function indentSelection(
	content: string,
	start: number,
	end: number,
	outdent = false
): EditorSelection {
	const range = clampRange(content, start, end);
	const { blockStart, blockEnd } = getLineBounds(content, range.start, range.end);
	const rawLines = content.slice(blockStart, blockEnd).split('\n');

	let cursorOffset = blockStart;
	let startDelta = 0;
	let endDelta = 0;

	const updatedLines = rawLines.map((rawLine) => {
		const lineStart = cursorOffset;
		const lineEnd = lineStart + rawLine.length;
		let nextLine = rawLine;
		let delta = 0;

		if (outdent) {
			if (rawLine.startsWith(INDENT_UNIT)) {
				nextLine = rawLine.slice(INDENT_UNIT.length);
				delta = -INDENT_UNIT.length;
			} else if (rawLine.startsWith('\t')) {
				nextLine = rawLine.slice(1);
				delta = -1;
			} else if (rawLine.startsWith(' ')) {
				nextLine = rawLine.slice(1);
				delta = -1;
			}

			if (delta < 0) {
				const removed = -delta;
				if (lineStart < range.start) {
					startDelta -= Math.min(removed, range.start - lineStart);
				}
				if (lineStart < range.end) {
					endDelta -= Math.min(removed, range.end - lineStart);
				}
			}
		} else {
			nextLine = `${INDENT_UNIT}${rawLine}`;
			delta = INDENT_UNIT.length;
			if (lineStart <= range.start) {
				startDelta += delta;
			}
			if (lineStart <= range.end) {
				endDelta += delta;
			}
		}

		cursorOffset = lineEnd + 1;
		return nextLine;
	});

	const replacement = updatedLines.join('\n');
	const nextContent = content.slice(0, blockStart) + replacement + content.slice(blockEnd);
	const nextStart = Math.max(blockStart, Math.min(nextContent.length, range.start + startDelta));
	const nextEnd = Math.max(nextStart, Math.min(nextContent.length, range.end + endDelta));
	return { content: nextContent, start: nextStart, end: nextEnd };
}

export function insertSmartLink(content: string, start: number, end: number): EditorSelection {
	const range = clampRange(content, start, end);
	const selected = content.slice(range.start, range.end);
	const trimmed = selected.trim();
	const before = content.slice(0, range.start);
	const after = content.slice(range.end);

	if (URL_RE.test(trimmed)) {
		const inserted = `[link](${trimmed})`;
		return {
			content: before + inserted + after,
			start: range.start + 1,
			end: range.start + 5
		};
	}

	if (trimmed.length > 0) {
		const inserted = `[${trimmed}](https://)`;
		const urlStart = range.start + 1 + trimmed.length + 2;
		return {
			content: before + inserted + after,
			start: urlStart,
			end: urlStart + 'https://'.length
		};
	}

	const inserted = '[link](https://)';
	return {
		content: before + inserted + after,
		start: range.start + 1,
		end: range.start + 5
	};
}

function insertFencedBlock(
	content: string,
	start: number,
	end: number,
	fence: string
): EditorSelection {
	const range = clampRange(content, start, end);
	const eol = detectEol(content);
	const before = content.slice(0, range.start);
	const selected = content.slice(range.start, range.end);
	const after = content.slice(range.end);

	const leading = range.start > 0 && content[range.start - 1] !== '\n' ? eol : '';
	const trailing =
		range.end < content.length && content[range.end] !== '\n' && content[range.end] !== '\r'
			? eol
			: '';

	const open = `${leading}${fence}${eol}`;
	const close = `${eol}${fence}${trailing}`;
	const nextContent = `${before}${open}${selected}${close}${after}`;
	const innerStart = range.start + open.length;
	const innerEnd = innerStart + selected.length;
	return {
		content: nextContent,
		start: innerStart,
		end: innerEnd
	};
}

export function insertCodeBlock(content: string, start: number, end: number): EditorSelection {
	return insertFencedBlock(content, start, end, '```');
}

export function insertMathBlock(content: string, start: number, end: number): EditorSelection {
	return insertFencedBlock(content, start, end, '$$');
}

function findEnclosingAsteriskFormats(
	line: string,
	relStart: number,
	relEnd: number
): { bold: boolean; italic: boolean } {
	let boldOpen = -1;
	let italicOpen = -1;
	let bold = false;
	let italic = false;

	let i = 0;
	while (i < line.length) {
		if (line[i] !== '*') {
			i += 1;
			continue;
		}
		let runLen = 0;
		while (i + runLen < line.length && line[i + runLen] === '*') {
			runLen += 1;
		}

		const runStart = i;
		const runEnd = i + runLen;

		if (runLen >= 3) {
			if (boldOpen >= 0 && italicOpen >= 0) {
				if (boldOpen <= relStart && relEnd <= runEnd) bold = true;
				if (italicOpen <= relStart && relEnd <= runEnd) italic = true;
				boldOpen = -1;
				italicOpen = -1;
			} else if (boldOpen >= 0) {
				if (boldOpen <= relStart && relEnd <= runEnd) bold = true;
				boldOpen = -1;
				italicOpen = runStart;
			} else if (italicOpen >= 0) {
				if (italicOpen <= relStart && relEnd <= runEnd) italic = true;
				italicOpen = -1;
				boldOpen = runStart;
			} else {
				boldOpen = runStart;
				italicOpen = runStart;
			}
		} else if (runLen === 2) {
			if (boldOpen >= 0) {
				if (boldOpen <= relStart && relEnd <= runEnd) bold = true;
				boldOpen = -1;
			} else {
				boldOpen = runStart;
			}
		} else {
			if (italicOpen >= 0) {
				if (italicOpen <= relStart && relEnd <= runEnd) italic = true;
				italicOpen = -1;
			} else {
				italicOpen = runStart;
			}
		}

		i = runEnd;
	}

	return { bold, italic };
}

function isInsidePairedMarkerOnLine(
	line: string,
	relStart: number,
	relEnd: number,
	marker: string
): boolean {
	let open = -1;
	let i = 0;
	while (i < line.length) {
		if (marker === '`') {
			if (line[i] !== '`') {
				i += 1;
				continue;
			}
			let runLen = 0;
			while (i + runLen < line.length && line[i + runLen] === '`') {
				runLen += 1;
			}
			if (runLen === 1) {
				if (open >= 0) {
					if (open <= relStart && relEnd <= i + 1) {
						return true;
					}
					open = -1;
				} else {
					open = i;
				}
			}
			i += runLen;
			continue;
		}

		if (line.startsWith(marker, i)) {
			const endIdx = i + marker.length;
			if (open >= 0) {
				if (open <= relStart && relEnd <= endIdx) {
					return true;
				}
				open = -1;
			} else {
				open = i;
			}
			i = endIdx;
			continue;
		}

		i += 1;
	}

	return false;
}

export function detectActiveFormats(content: string, start: number, end: number): ActiveFormats {
	const range = clampRange(content, start, end);
	const prevNl = range.start > 0 ? content.lastIndexOf('\n', range.start - 1) : -1;
	const lineStart = prevNl === -1 ? 0 : prevNl + 1;
	const nextNl = content.indexOf('\n', range.start);
	const lineEndRaw = nextNl === -1 ? content.length : nextNl;
	const lineEnd =
		lineEndRaw > lineStart && content[lineEndRaw - 1] === '\r' ? lineEndRaw - 1 : lineEndRaw;

	const currentLine = content.slice(lineStart, lineEnd);
	const parts = splitLineParts(currentLine);

	const relStart = range.start - lineStart;
	const relEnd = Math.min(currentLine.length, range.end - lineStart);
	const sameLine = range.end <= lineEndRaw;

	let bold = false;
	let italic = false;
	let strikethrough = false;
	let code = false;

	// Skip expensive inline scans on huge selections or ultra-long single lines.
	if (range.end - range.start <= 2048 && currentLine.length <= 4096) {
		const selected = content.slice(range.start, range.end);
		bold = hasOuterMarker(content, range.start, range.end, '**') || hasInnerMarker(selected, '**');
		italic = hasOuterMarker(content, range.start, range.end, '*') || hasInnerMarker(selected, '*');
		strikethrough =
			hasOuterMarker(content, range.start, range.end, '~~') || hasInnerMarker(selected, '~~');
		code = hasOuterMarker(content, range.start, range.end, '`') || hasInnerMarker(selected, '`');

		if (sameLine) {
			const asteriskFormats = findEnclosingAsteriskFormats(currentLine, relStart, relEnd);
			bold = bold || asteriskFormats.bold;
			italic = italic || asteriskFormats.italic;
			strikethrough =
				strikethrough || isInsidePairedMarkerOnLine(currentLine, relStart, relEnd, '~~');
			code = code || isInsidePairedMarkerOnLine(currentLine, relStart, relEnd, '`');
		}
	}

	const checklist = hasPrefixKind(parts.body, 'checklist');
	const bulletList = hasPrefixKind(parts.body, 'bullet');
	const orderedList = hasPrefixKind(parts.body, 'ordered');
	const quote = hasPrefixKind(parts.body, 'quote');
	const headingLevel = getHeadingLevel(parts.body);

	return {
		bold,
		italic,
		strikethrough,
		code,
		headingLevel,
		checklist,
		bulletList,
		orderedList,
		quote
	};
}

function cloneSelection(state: EditorSelection): EditorSelection {
	return { content: state.content, start: state.start, end: state.end };
}

function selectionsEqual(a: EditorSelection, b: EditorSelection): boolean {
	return a.content === b.content && a.start === b.start && a.end === b.end;
}

const DEFAULT_HISTORY_MAX_TOTAL_CHARS = 4_000_000;
const MIN_HISTORY_ENTRIES = 5;

export class EditorHistory {
	private stack: EditorSelection[];
	private index: number;
	private readonly maxSize: number;
	private readonly maxTotalChars: number;
	private totalChars: number;

	constructor(
		initial: EditorSelection,
		maxSize = DEFAULT_HISTORY_MAX_SIZE,
		maxTotalChars = DEFAULT_HISTORY_MAX_TOTAL_CHARS
	) {
		this.maxSize =
			Number.isFinite(maxSize) && maxSize >= 1 ? Math.trunc(maxSize) : DEFAULT_HISTORY_MAX_SIZE;
		this.maxTotalChars =
			Number.isFinite(maxTotalChars) && maxTotalChars >= 1024
				? Math.trunc(maxTotalChars)
				: DEFAULT_HISTORY_MAX_TOTAL_CHARS;
		this.stack = [cloneSelection(initial)];
		this.index = 0;
		this.totalChars = initial.content.length;
	}

	push(state: EditorSelection): void {
		const current = this.stack[this.index];
		if (current && selectionsEqual(current, state)) {
			return;
		}
		if (this.index < this.stack.length - 1) {
			for (let i = this.index + 1; i < this.stack.length; i += 1) {
				this.totalChars -= this.stack[i]?.content.length ?? 0;
			}
			this.stack = this.stack.slice(0, this.index + 1);
		}
		this.stack.push(cloneSelection(state));
		this.totalChars += state.content.length;
		const minKeep = Math.min(MIN_HISTORY_ENTRIES, this.maxSize);
		while (
			this.stack.length > this.maxSize ||
			(this.stack.length > minKeep && this.totalChars > this.maxTotalChars)
		) {
			const removed = this.stack.shift();
			if (removed) {
				this.totalChars -= removed.content.length;
			}
		}
		this.index = this.stack.length - 1;
	}

	undo(): EditorSelection | null {
		if (this.index <= 0) {
			return null;
		}
		this.index -= 1;
		const item = this.stack[this.index];
		return item ? cloneSelection(item) : null;
	}

	redo(): EditorSelection | null {
		if (this.index >= this.stack.length - 1) {
			return null;
		}
		this.index += 1;
		const item = this.stack[this.index];
		return item ? cloneSelection(item) : null;
	}

	reset(initial: EditorSelection): void {
		this.stack = [cloneSelection(initial)];
		this.index = 0;
		this.totalChars = initial.content.length;
	}

	get canUndo(): boolean {
		return this.index > 0;
	}

	get canRedo(): boolean {
		return this.index < this.stack.length - 1;
	}
}
