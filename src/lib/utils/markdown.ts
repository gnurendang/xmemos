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

import { marked } from 'marked';
import DOMPurify from 'dompurify';

import { escapeHtml, highlightCodeBlock, onPrismReady } from './code-highlight.ts';

export { onPrismReady };

const MAX_RENDER_CACHE = 250;
const MAX_CACHEABLE_LENGTH = 60_000;
const renderCache = new Map<string, string>();

onPrismReady(() => {
	renderCache.clear();
});

/**
 * Cure53 DOMPurify-compliant URI allowlist: permits safe explicit URI schemes
 * (http/https/mailto/tel/geo/xmemos-media) AND plain non-scheme attribute values
 * (e.g., data-task-index="0", checked="", data-tag="dev/git", data-copy-code="1")
 * while strictly blocking javascript:, vbscript:, data:, and file: protocols.
 */
export const SAFE_ALLOWED_URI_REGEXP =
	/^(?:(?:https?|mailto|tel|geo|xmemos-media):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$)|$)/i;

type KatexLike = {
	renderToString: (tex: string, opts: { displayMode: boolean; throwOnError: boolean }) => string;
};

let katexEngine: KatexLike | null = null;
let katexLoadingPromise: Promise<void> | null = null;
const katexListeners = new Set<() => void>();

export function onKatexReady(listener: () => void): () => void {
	katexListeners.add(listener);
	return () => {
		katexListeners.delete(listener);
	};
}

function triggerLazyKatexLoad(): void {
	if (katexEngine || katexLoadingPromise || typeof window === 'undefined') return;
	katexLoadingPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
		.then(([mod]) => {
			katexEngine = mod.default;
			renderCache.clear();
			for (const cb of katexListeners) cb();
		})
		.catch(() => {
			katexLoadingPromise = null;
		});
}

function renderMathExpressions(input: string): string {
	if (!input.includes('$')) return input;

	// Preserve fenced and inline code segments so `$` inside shell/code blocks is never parsed as KaTeX
	const segments = input.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
	return segments
		.map((seg, idx) => {
			if (idx % 2 === 1) return seg;

			// Block math: $$ ... $$
			let out = seg.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) => {
				if (!katexEngine) {
					triggerLazyKatexLoad();
					return `<code>${escapeHtml(expr.trim())}</code>`;
				}
				try {
					return `<div class="my-2 overflow-x-auto">${katexEngine.renderToString(expr.trim(), {
						displayMode: true,
						throwOnError: false
					})}</div>`;
				} catch {
					return `<code>${escapeHtml(expr)}</code>`;
				}
			});

			// Inline math: $...$
			out = out.replace(/(?<!\$)\$([^$\n]+?)\$(?!\$)/g, (_match, expr: string) => {
				if (!katexEngine) {
					triggerLazyKatexLoad();
					return `<code>${escapeHtml(expr.trim())}</code>`;
				}
				try {
					return katexEngine.renderToString(expr.trim(), {
						displayMode: false,
						throwOnError: false
					});
				} catch {
					return `<code>${escapeHtml(expr)}</code>`;
				}
			});

			return out;
		})
		.join('');
}

/**
 * Highlights #tags strictly outside <pre>, <code>, and HTML attributes so code comments
 * like `# Summarize the last commit` or `#include <stdio.h>` are never corrupted.
 */
function highlightProseTags(html: string): string {
	const parts = html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<[^>]+>)/g);
	return parts
		.map((part, idx) => {
			if (idx % 2 === 1) return part;
			return part.replace(
				/(^|[\s(])#([\p{L}\p{N}_\-/]+)/gu,
				(_m, prefix: string, tag: string) =>
					`${prefix}<button type="button" class="xm-tag" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`
			);
		})
		.join('');
}

const BLOCK_CONSTRUCT_START = /^(?:#|>|[-*+]\s|\d+[.)]\s|\||---|[*]{3}|___|```|~~~|\$\$)/;
const CODE_FENCE_OPEN = /^[ ]{0,3}(`{3,}|~{3,})/;
const LEADING_1_TO_3_SPACES = /^([ ]{1,3})(?=\S)/;

/**
 * Preserves intentional 1-3 leading ASCII spaces outside fenced code blocks and
 * multi-line $$ math blocks by converting them to NBSP for render-only parity
 * without mutating stored Markdown or breaking 4-space CommonMark code blocks.
 */
export function preserveRenderWhitespace(markdown: string): string {
	if (!markdown.includes(' ')) return markdown;

	const lines = markdown.split('\n');
	let inCodeFence = false;
	let fenceChar = '';
	let fenceLength = 0;
	let inMathBlock = false;

	for (let i = 0; i < lines.length; i += 1) {
		const rawLine = lines[i] ?? '';
		const hasCr = rawLine.endsWith('\r');
		const line = hasCr ? rawLine.slice(0, -1) : rawLine;

		if (inCodeFence) {
			const trimmedStart = line.replace(/^[ ]{0,3}/, '');
			if (
				trimmedStart.length >= fenceLength &&
				trimmedStart.startsWith(fenceChar.repeat(fenceLength))
			) {
				let j = fenceLength;
				while (j < trimmedStart.length && trimmedStart[j] === fenceChar) j += 1;
				if (/^[ \t]*$/.test(trimmedStart.slice(j))) {
					inCodeFence = false;
					fenceChar = '';
					fenceLength = 0;
				}
			}
			continue;
		}

		const trimmed = line.trimStart();
		const leadingSpacesCount = line.length - trimmed.length;
		if (inMathBlock) {
			if (trimmed.trimEnd().endsWith('$$')) {
				inMathBlock = false;
			}
			continue;
		}

		const fenceMatch = CODE_FENCE_OPEN.exec(line);
		if (fenceMatch) {
			const marker = fenceMatch[1] ?? '';
			const char = marker[0] ?? '';
			// Backtick info strings cannot contain backticks in CommonMark
			if (char === '~' || !line.slice((fenceMatch[0] ?? '').length).includes('`')) {
				inCodeFence = true;
				fenceChar = char;
				fenceLength = marker.length;
				continue;
			}
		}

		if (leadingSpacesCount <= 3 && trimmed.startsWith('$$')) {
			const afterOpen = trimmed.slice(2).trimEnd();
			if (afterOpen.length === 0 || !afterOpen.endsWith('$$')) {
				inMathBlock = true;
			}
			continue;
		}

		const leadingMatch = LEADING_1_TO_3_SPACES.exec(line);
		if (!leadingMatch) continue;
		const leadingSpaces = leadingMatch[1] ?? '';
		const rest = line.slice(leadingSpaces.length);
		if (BLOCK_CONSTRUCT_START.test(rest)) continue;

		lines[i] = `${'\u00A0'.repeat(leadingSpaces.length)}${rest}${hasCr ? '\r' : ''}`;
	}

	return lines.join('\n');
}

/**
 * Renders GFM Markdown + KaTeX math + smart multi-language PrismJS code highlighting
 * + clickable #tags + indexed interactive task checkboxes, strictly sanitized via DOMPurify,
 * with a bounded LRU cache for instant 60/120fps timeline scrolling.
 */
export function renderMemoMarkdown(markdown: string): string {
	const shouldCache = markdown.length <= MAX_CACHEABLE_LENGTH;
	const cacheKey = `${typeof window === 'undefined' ? 'ssr' : 'dom'}:${markdown}`;
	if (shouldCache) {
		const cached = renderCache.get(cacheKey);
		if (cached !== undefined) {
			renderCache.delete(cacheKey);
			renderCache.set(cacheKey, cached);
			return cached;
		}
	}

	let taskIndex = 0;

	const renderer = new marked.Renderer();
	renderer.code = ({ text, lang }) => {
		const { language, displayLabel, html } = highlightCodeBlock(text, lang);
		const safeLang = escapeHtml(language || 'text');
		const safeLabel = escapeHtml(displayLabel || 'text');
		return `<div class="xm-code-block"><div class="xm-code-header"><span class="xm-code-lang">${safeLabel}</span><button type="button" class="xm-code-copy" data-copy-code="1" aria-label="Copy code">Copy</button></div><pre class="language-${safeLang}"><code class="language-${safeLang}">${html}</code></pre></div>`;
	};

	renderer.space = ({ raw }) => {
		const newlines = (raw.match(/\n/g) ?? []).length;
		return newlines >= 3
			? '<div class="xm-blank-line" aria-hidden="true"></div>'.repeat(newlines - 2)
			: '';
	};

	// Suppress marked's built-in disabled <input type="checkbox"> so we never render duplicate boxes
	renderer.checkbox = () => '';

	renderer.listitem = function (token) {
		// Assign pre-order index BEFORE recursing into nested lists so indices match Rust's top-down line order 1:1
		const idx = token.task ? taskIndex++ : -1;
		const contentTokens = token.task
			? token.tokens.filter((t) => t.type !== 'checkbox')
			: token.tokens;
		const rawInner = this.parser.parse(contentTokens).replace(/\n+$/, '');
		const inner = rawInner
			.replace(/^<p>([\s\S]*?)<\/p>$/, '$1')
			.replace(/<input(?![^>]*class="xm-task-checkbox")\b[^>]*type=["']checkbox["'][^>]*>\s*/gi, '')
			.replace(/\n+(?=<[uo]l\b)/g, '')
			.replace(/(<\/[uo]l>)\n+/g, '$1')
			.replace(/\n+$/, '');
		if (token.task) {
			const checkedAttr = token.checked ? ' checked' : '';
			return `<li class="xm-task-item"><input type="checkbox" class="xm-task-checkbox" data-task-index="${idx}"${checkedAttr} /><div class="xm-task-label">${inner}</div></li>`;
		}
		return `<li>${inner}</li>`;
	};

	const withPreservedSpace = preserveRenderWhitespace(markdown);
	const withMath = renderMathExpressions(withPreservedSpace);
	const rawHtml = marked.parse(withMath, {
		gfm: true,
		breaks: true,
		renderer
	}) as string;

	const withTags = highlightProseTags(rawHtml);

	const result =
		typeof window === 'undefined'
			? withTags
			: DOMPurify.sanitize(withTags, {
					ADD_TAGS: [
						'input',
						'button',
						'math',
						'semantics',
						'mrow',
						'mi',
						'mo',
						'mn',
						'msup',
						'msub',
						'mfrac',
						'annotation'
					],
					ADD_ATTR: [
						'type',
						'checked',
						'data-task-index',
						'data-tag',
						'data-copy-code',
						'class',
						'aria-hidden',
						'aria-label',
						'xmlns'
					],
					FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link'],
					ALLOWED_URI_REGEXP: SAFE_ALLOWED_URI_REGEXP
				});

	if (shouldCache) {
		if (renderCache.size >= MAX_RENDER_CACHE) {
			const oldestKey = renderCache.keys().next().value;
			if (oldestKey !== undefined) renderCache.delete(oldestKey);
		}
		renderCache.set(cacheKey, result);
	}
	return result;
}

export function stripMarkdownToPlainText(markdown: string): string {
	return markdown
		.replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-zA-Z0-9_-]*\n?/g, '').trim())
		.replace(/`([^`]+)`/g, '$1')
		.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/[*_~>]/g, '')
		.trim();
}

function escapeRegExp(raw: string): string {
	return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SKIP_HIGHLIGHT_TAGS = new Set([
	'svg',
	'math',
	'script',
	'style',
	'mark',
	'textarea',
	'title'
]);

const HTML_ENTITY_REGEXP = /&(?:#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi;

function isAsciiAlpha(code: number): boolean {
	return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAsciiWhitespace(code: number): boolean {
	return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

function isTagNameTerminator(code: number): boolean {
	return isAsciiWhitespace(code) || code === 47 || code === 62;
}

function findRawTextEnd(html: string, start: number, tagName: string): number {
	const len = html.length;
	const tagLen = tagName.length;
	let pos = start;

	while (pos < len) {
		const lt = html.indexOf('<', pos);
		if (lt === -1) return len;
		if (lt + 2 + tagLen < len && html.charCodeAt(lt + 1) === 47) {
			let matched = true;
			for (let k = 0; k < tagLen; k += 1) {
				const ch = html.charCodeAt(lt + 2 + k);
				const lowerCh = ch >= 65 && ch <= 90 ? ch + 32 : ch;
				if (lowerCh !== tagName.charCodeAt(k)) {
					matched = false;
					break;
				}
			}
			if (matched && isTagNameTerminator(html.charCodeAt(lt + 2 + tagLen))) {
				return lt;
			}
		}
		pos = lt + 1;
	}

	return len;
}

function highlightTextChunk(text: string, pattern: RegExp): string {
	if (!text) return text;
	const wrapMatch = (matched: string): string => `<mark class="xm-search-mark">${matched}</mark>`;

	if (!text.includes('&')) {
		return text.replace(pattern, wrapMatch);
	}

	let out = '';
	let lastIndex = 0;
	HTML_ENTITY_REGEXP.lastIndex = 0;

	let match: RegExpExecArray | null = HTML_ENTITY_REGEXP.exec(text);
	while (match !== null) {
		if (match.index > lastIndex) {
			out += text.slice(lastIndex, match.index).replace(pattern, wrapMatch);
		}
		out += match[0];
		lastIndex = match.index + match[0].length;
		match = HTML_ENTITY_REGEXP.exec(text);
	}

	if (lastIndex < text.length) {
		out += text.slice(lastIndex).replace(pattern, wrapMatch);
	}

	return out;
}

/**
 * Safely highlights case-insensitive search term matches inside rendered HTML text nodes ONLY.
 * Pure character-level O(n) HTML5 tokenizer that runs identically in Node (Vitest/SSR) and Browser.
 * Never mutates HTML tags, attributes, href URLs, comments, entities, SVG icons, or KaTeX <math> nodes.
 */
export function highlightHtmlMatches(html: string, terms: string[]): string {
	const cleaned = Array.from(
		new Set(
			terms
				.flatMap((t) => t.trim().split(/\s+/))
				.map((t) => t.trim())
				.filter((t) => t.length > 0)
		)
	).sort((a, b) => b.length - a.length);

	if (cleaned.length === 0 || html.length === 0) return html;

	const pattern = new RegExp(`(${cleaned.map(escapeRegExp).join('|')})`, 'gi');
	const len = html.length;
	const skipStack: string[] = [];
	let out = '';
	let textStart = 0;
	let i = 0;

	const flushText = (end: number): void => {
		if (end <= textStart) return;
		const chunk = html.slice(textStart, end);
		out += skipStack.length > 0 ? chunk : highlightTextChunk(chunk, pattern);
	};

	while (i < len) {
		const lt = html.indexOf('<', i);
		if (lt === -1) break;
		i = lt;

		// HTML comment: <!-- ... --> or abruptly closed <!-- ... --!>
		if (html.startsWith('<!--', i)) {
			flushText(i);
			let j = i + 4;
			while (j < len) {
				if (html.charCodeAt(j) === 45 && html.charCodeAt(j + 1) === 45) {
					if (html.charCodeAt(j + 2) === 62) {
						j += 3;
						break;
					}
					if (html.charCodeAt(j + 2) === 33 && html.charCodeAt(j + 3) === 62) {
						j += 4;
						break;
					}
				}
				j += 1;
			}
			out += html.slice(i, j);
			i = j;
			textStart = j;
			continue;
		}

		// Declaration or processing instruction: <!...> or <?...>
		const nextCode = html.charCodeAt(i + 1);
		if (nextCode === 33 || nextCode === 63) {
			flushText(i);
			const gt = html.indexOf('>', i + 2);
			const end = gt === -1 ? len : gt + 1;
			out += html.slice(i, end);
			i = end;
			textStart = end;
			continue;
		}

		// Potential opening or closing HTML tag
		let j = i + 1;
		const isClosing = html.charCodeAt(j) === 47;
		if (isClosing) {
			j += 1;
		}

		if (!isAsciiAlpha(html.charCodeAt(j))) {
			i += 1;
			continue;
		}

		const nameStart = j;
		while (j < len && !isTagNameTerminator(html.charCodeAt(j))) {
			j += 1;
		}
		const tagName = html.slice(nameStart, j).toLowerCase();

		// Scan attributes respecting single/double quotes (including '>' inside quotes)
		let quote = 0;
		while (j < len) {
			const ch = html.charCodeAt(j);
			if (quote !== 0) {
				if (ch === quote) quote = 0;
			} else if (ch === 34 || ch === 39) {
				quote = ch;
			} else if (ch === 62) {
				break;
			}
			j += 1;
		}

		if (j >= len) {
			flushText(i);
			out += html.slice(i);
			textStart = len;
			i = len;
			break;
		}

		let selfCloseIdx = j - 1;
		while (selfCloseIdx >= nameStart && isAsciiWhitespace(html.charCodeAt(selfCloseIdx))) {
			selfCloseIdx -= 1;
		}
		const isSelfClosing = !isClosing && html.charCodeAt(selfCloseIdx) === 47;

		flushText(i);
		const tagEnd = j + 1;
		out += html.slice(i, tagEnd);
		i = tagEnd;
		textStart = tagEnd;

		if (isClosing) {
			const stackIdx = skipStack.lastIndexOf(tagName);
			if (stackIdx !== -1) {
				skipStack.splice(stackIdx, 1);
			}
		} else if (!isSelfClosing && SKIP_HIGHLIGHT_TAGS.has(tagName)) {
			skipStack.push(tagName);
			if (tagName === 'script' || tagName === 'style') {
				const rawEnd = findRawTextEnd(html, i, tagName);
				if (rawEnd > i) {
					out += html.slice(i, rawEnd);
				}
				i = rawEnd;
				textStart = rawEnd;
			}
		}
	}

	flushText(len);
	return out;
}
