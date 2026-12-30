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

import type PrismType from 'prismjs';

type PrismModule = typeof PrismType;

let prismInstance: PrismModule | null = null;
let prismCorePromise: Promise<PrismModule> | null = null;
let bashEnhanced = false;
const loadedLanguages = new Set<string>(['markup', 'css', 'clike', 'javascript']);
const languagePromises = new Map<string, Promise<void>>();
const prismListeners = new Set<() => void>();

// Lazy loaders for PrismJS grammars (all bundled locally, zero network calls)
const PRISM_LOADERS: Record<string, () => Promise<unknown>> = {
	'markup-templating': () => import('prismjs/components/prism-markup-templating'),
	c: () => import('prismjs/components/prism-c'),
	cpp: () => import('prismjs/components/prism-cpp'),
	csharp: () => import('prismjs/components/prism-csharp'),
	java: () => import('prismjs/components/prism-java'),
	kotlin: () => import('prismjs/components/prism-kotlin'),
	swift: () => import('prismjs/components/prism-swift'),
	dart: () => import('prismjs/components/prism-dart'),
	go: () => import('prismjs/components/prism-go'),
	rust: () => import('prismjs/components/prism-rust'),
	typescript: () => import('prismjs/components/prism-typescript'),
	jsx: () => import('prismjs/components/prism-jsx'),
	tsx: () => import('prismjs/components/prism-tsx'),
	scss: () => import('prismjs/components/prism-scss'),
	python: () => import('prismjs/components/prism-python'),
	ruby: () => import('prismjs/components/prism-ruby'),
	php: () => import('prismjs/components/prism-php'),
	bash: () => import('prismjs/components/prism-bash'),
	'shell-session': () => import('prismjs/components/prism-shell-session'),
	powershell: () => import('prismjs/components/prism-powershell'),
	docker: () => import('prismjs/components/prism-docker'),
	json: () => import('prismjs/components/prism-json'),
	yaml: () => import('prismjs/components/prism-yaml'),
	toml: () => import('prismjs/components/prism-toml'),
	sql: () => import('prismjs/components/prism-sql'),
	ini: () => import('prismjs/components/prism-ini'),
	markdown: () => import('prismjs/components/prism-markdown'),
	diff: () => import('prismjs/components/prism-diff')
};

// Explicit dependency chains beyond core grammars (markup, css, clike, javascript)
const PRISM_DEPS: Record<string, readonly string[]> = {
	cpp: ['c'],
	php: ['markup-templating'],
	tsx: ['jsx', 'typescript'],
	'shell-session': ['bash']
};

export function onPrismReady(listener: () => void): () => void {
	prismListeners.add(listener);
	return () => {
		prismListeners.delete(listener);
	};
}

function notifyPrismReady(): void {
	for (const listener of prismListeners) {
		listener();
	}
}

function enhanceBashGrammar(prism: PrismModule): void {
	if (bashEnhanced || !prism.languages.bash) return;
	bashEnhanced = true;
	prism.languages.insertBefore('bash', 'function', {
		'cli-tool': {
			pattern:
				/(^|[\s;|&])(?:git|pnpm|npm|npx|yarn|bun|cargo|rustc|tauri|docker|kubectl|helm|terraform|gh|curl|wget|ssh|scp|rsync|systemctl|journalctl|apt|apt-get|dnf|pacman|brew|pip|pip3|uv|python|python3|node|deno|go|make|cmake)(?=$|[\s;|&])/,
			lookbehind: true,
			alias: 'function'
		}
	});
}

function ensurePrismCore(): Promise<PrismModule> {
	if (prismInstance) return Promise.resolve(prismInstance);
	if (prismCorePromise) return prismCorePromise;

	prismCorePromise = import('prismjs')
		.then((mod) => {
			const instance = ((mod as { default?: PrismModule }).default ?? mod) as PrismModule;
			if (typeof globalThis !== 'undefined') {
				const g = globalThis as typeof globalThis & { Prism?: PrismModule };
				if (!g.Prism) {
					g.Prism = instance;
				}
			}
			prismInstance = instance;
			return instance;
		})
		.catch((err) => {
			prismCorePromise = null;
			throw err;
		});

	return prismCorePromise;
}

function ensurePrismLanguage(language: string): Promise<void> {
	if (typeof window === 'undefined' || !language || language === 'text') {
		return Promise.resolve();
	}
	if (prismInstance && prismInstance.languages[language]) {
		loadedLanguages.add(language);
		return Promise.resolve();
	}
	const existing = languagePromises.get(language);
	if (existing) return existing;

	const loader = PRISM_LOADERS[language];
	if (!loader && !loadedLanguages.has(language)) {
		return Promise.resolve();
	}

	const promise = (async () => {
		const prism = await ensurePrismCore();
		const deps = PRISM_DEPS[language];
		if (deps) {
			for (const dep of deps) {
				await ensurePrismLanguage(dep);
			}
		}
		if (loader && !prism.languages[language]) {
			await loader();
		}
		if (language === 'bash') {
			enhanceBashGrammar(prism);
		}
		if (prism.languages[language]) {
			loadedLanguages.add(language);
			notifyPrismReady();
		}
	})().catch(() => {
		languagePromises.delete(language);
	});

	languagePromises.set(language, promise);
	return promise;
}

const LANGUAGE_ALIASES: Record<string, string> = {
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	console: 'shell-session',
	py: 'python',
	py3: 'python',
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	ts: 'typescript',
	mts: 'typescript',
	rs: 'rust',
	golang: 'go',
	rb: 'ruby',
	kt: 'kotlin',
	kts: 'kotlin',
	cs: 'csharp',
	'c#': 'csharp',
	'c++': 'cpp',
	cc: 'cpp',
	cxx: 'cpp',
	hpp: 'cpp',
	h: 'c',
	yml: 'yaml',
	dockerfile: 'docker',
	ps: 'powershell',
	ps1: 'powershell',
	pwsh: 'powershell',
	md: 'markdown',
	html: 'markup',
	xml: 'markup',
	svg: 'markup',
	svelte: 'markup',
	vue: 'markup',
	patch: 'diff',
	conf: 'ini',
	cfg: 'ini',
	env: 'ini',
	sqlite: 'sql',
	postgres: 'sql',
	postgresql: 'sql',
	mysql: 'sql',
	plaintext: 'text',
	txt: 'text',
	plain: 'text'
};

export function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function normalizeLanguage(rawLang?: string | null): string {
	const cleaned = (rawLang ?? '').trim().toLowerCase().replace(/^language-/, '');
	if (!cleaned) return '';
	return LANGUAGE_ALIASES[cleaned] ?? cleaned;
}

export function detectCodeLanguage(code: string): string {
	const trimmed = code.trim();
	if (!trimmed) return 'text';

	const firstLine = trimmed.split('\n', 1)[0] ?? '';
	if (firstLine.startsWith('#!')) {
		if (/python/.test(firstLine)) return 'python';
		if (/node|deno|bun/.test(firstLine)) return 'javascript';
		if (/ruby/.test(firstLine)) return 'ruby';
		if (/php/.test(firstLine)) return 'php';
		if (/bash|sh|zsh/.test(firstLine)) return 'bash';
	}

	if (/^(?:diff --git |@@ -\d+,\d+ \+\d+,\d+ @@|--- a\/|\+\+\+ b\/)/m.test(trimmed)) {
		return 'diff';
	}

	if (
		(trimmed.startsWith('{') && trimmed.endsWith('}')) ||
		(trimmed.startsWith('[') && trimmed.endsWith(']'))
	) {
		try {
			JSON.parse(trimmed);
			return 'json';
		} catch {
			// Not strict JSON
		}
	}

	if (/^<!doctype\s+html/i.test(trimmed) || /^<(?:html|head|body|div|section|main|script|style|svg)\b/i.test(trimmed)) {
		return 'markup';
	}

	if (/^(?:FROM|RUN|CMD|COPY|ADD|WORKDIR|ENV|EXPOSE|ENTRYPOINT)\s+/m.test(trimmed) && /^FROM\s+/m.test(trimmed)) {
		return 'docker';
	}

	if (
		/\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|PRAGMA\s+\w+)\b/i.test(
			trimmed
		) ||
		(/\bSELECT\s+\S/i.test(trimmed) && /\bFROM\s+\w/i.test(trimmed))
	) {
		return 'sql';
	}

	if (
		/\b(?:pub\s+fn|fn\s+\w+\s*\(|let\s+mut\s+|impl\s+|match\s+\w+|println!|use\s+\w+::|Result<|Option<)\b/.test(
			trimmed
		)
	) {
		return 'rust';
	}

	if (/\b(?:package\s+\w+|func\s+(?:\([^)]+\)\s*)?\w+\(|fmt\.Print|:=)\b/.test(trimmed)) {
		return 'go';
	}

	if (
		/(?:^\s*def\s+\w+\s*\(|^\s*class\s+\w+.*:|^\s*from\s+[\w.]+\s+import\s+|^\s*elif\s+|__name__\s*==\s*['"]__main__['"])/m.test(
			trimmed
		)
	) {
		return 'python';
	}

	if (/^\s*#include\s*[<"]/m.test(trimmed)) {
		return /\b(?:std::|cout|cin|vector<|namespace\s+|template\s*<|class\s+)\b/.test(trimmed)
			? 'cpp'
			: 'c';
	}

	if (/^<\?php\b/i.test(trimmed)) return 'php';

	if (/\b(?:public\s+class|private\s+static\s+final|System\.out\.println)\b/.test(trimmed)) {
		return 'java';
	}
	if (/\b(?:fun\s+\w+\s*\(|val\s+\w+\s*[:=]|data\s+class)\b/.test(trimmed)) {
		return 'kotlin';
	}

	if (
		/\b(?:interface\s+\w+|type\s+\w+\s*=|:\s*(?:string|number|boolean|void|Promise<)|\$state<|\$derived)\b/.test(
			trimmed
		)
	) {
		return 'typescript';
	}
	if (
		/\b(?:const|let|var)\s+\w+\s*=|\bfunction\s+\w+\s*\(|=>\s*\{|import\s+.+\s+from\s+['"]|console\.log\(/.test(
			trimmed
		)
	) {
		return 'javascript';
	}

	if (/(?:^|\n)\s*(?:@media|@keyframes|:root|\.[a-z_-][\w-]*\s*\{|#[a-z_-][\w-]*\s*\{)/i.test(trimmed)) {
		return 'css';
	}

	if (
		/(?:^|\n)\s*(?:\$\s+)?(?:git|pnpm|npm|npx|yarn|bun|cargo|docker|kubectl|sudo|curl|wget|apt|apt-get|brew|cd|ls|mkdir|rm|cp|mv|chmod|chown|export|echo|grep|sed|awk|cat|ssh|systemctl)\s+/m.test(
			trimmed
		)
	) {
		return 'bash';
	}

	if (/^\[[\w.-]+\]\s*$/m.test(trimmed) && /^\s*[\w.-]+\s*=\s*(?:"|'|true|false|\d|\[)/m.test(trimmed)) {
		return 'toml';
	}

	if (/^(?:[a-zA-Z_][\w.-]*:\s+.+\n?){2,}$/m.test(trimmed) && !/[{};]/.test(trimmed)) {
		return 'yaml';
	}

	return 'text';
}

function highlightGenericComments(code: string): string {
	const escaped = escapeHtml(code);
	return escaped.replace(
		/(\/\*[\s\S]*?\*\/|&lt;!--[\s\S]*?--&gt;|(?:^|(?<=\s))\/\/[^\n]*|(?:^|(?<=\s))--[^\n]*|(?:^|(?<=\s))#[^\n]*)/gm,
		'<span class="token comment">$1</span>'
	);
}

export interface HighlightedCodeResult {
	language: string;
	displayLabel: string;
	html: string;
}

export function highlightCodeBlock(code: string, rawLang?: string | null): HighlightedCodeResult {
	const explicit = normalizeLanguage(rawLang);
	const language = explicit || detectCodeLanguage(code);
	const displayLabel =
		language === 'markup' && rawLang?.trim() ? rawLang.trim().toLowerCase() : language;

	const grammar =
		prismInstance && language && language !== 'text' ? prismInstance.languages[language] : null;
	if (prismInstance && grammar) {
		return {
			language,
			displayLabel,
			html: prismInstance.highlight(code, grammar, language)
		};
	}

	if (language && language !== 'text') {
		void ensurePrismLanguage(language);
	}

	return {
		language: language || 'text',
		displayLabel: explicit || language || 'text',
		html: highlightGenericComments(code)
	};
}
