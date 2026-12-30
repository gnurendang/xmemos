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

export type NavDirection = 'forward' | 'backward';
export type NavTrackResult = NavDirection | 'none';

export interface NavHistoryDeps {
	historyBack?: () => void;
	replaceGoto?: (href: string) => Promise<void> | void;
}

export interface NavHistoryStore {
	track(toKey: string, type: string, delta?: number | null): NavTrackResult;
	previousPath(): string | null;
	canGoBack(): boolean;
	consumeDirection(): NavDirection | null;
	goBack(fallbackHref?: string): Promise<void>;
	replaceBack(fallbackHref?: string): Promise<void>;
	replaceTop(newKey: string): void;
	reset(): void;
}

const MAX_STACK_ENTRIES = 100;

function shouldIgnorePath(path: string): boolean {
	if (!path) return true;
	if (path === '/auth' || path.startsWith('/auth?') || path.startsWith('/auth/')) return true;
	if (path.startsWith('/sticky/')) return true;
	return false;
}

async function defaultReplaceGoto(href: string): Promise<void> {
	const { goto } = await import('$app/navigation');
	await goto(href, { replace: true });
}

function defaultHistoryBack(): void {
	if (typeof window !== 'undefined' && window.history) {
		window.history.back();
	}
}

export function createNavHistory(deps: NavHistoryDeps = {}): NavHistoryStore {
	const historyBack = deps.historyBack ?? defaultHistoryBack;
	const replaceGoto = deps.replaceGoto ?? defaultReplaceGoto;

	let stack = $state<string[]>([]);
	let pendingDirection: NavDirection | null = null;
	let pendingReplace = false;

	function pushEntry(toKey: string): NavTrackResult {
		if (stack.at(-1) === toKey) {
			return 'none';
		}
		const next = [...stack, toKey];
		if (next.length > MAX_STACK_ENTRIES) {
			next.splice(0, next.length - MAX_STACK_ENTRIES);
		}
		stack = next;
		pendingDirection = 'forward';
		return 'forward';
	}

	function replaceTop(newKey: string): void {
		if (shouldIgnorePath(newKey)) return;
		if (stack.length === 0) {
			stack = [newKey];
			return;
		}
		const next = [...stack];
		next[next.length - 1] = newKey;
		stack = next;
	}

	return {
		track(toKey: string, type: string, delta?: number | null): NavTrackResult {
			if (shouldIgnorePath(toKey)) {
				return 'none';
			}

			if (type === 'popstate') {
				if (typeof delta === 'number' && delta < 0) {
					const popCount = Math.abs(delta);
					const next = stack.slice(0, Math.max(0, stack.length - popCount));
					if (next.length === 0 || next.at(-1) !== toKey) {
						if (next.length === 0) {
							next.push(toKey);
						} else {
							next[next.length - 1] = toKey;
						}
					}
					stack = next;
					pendingDirection = 'backward';
					return 'backward';
				}
				if (typeof delta === 'number' && delta > 0) {
					return pushEntry(toKey);
				}
				if (stack.length === 0 || stack.at(-1) !== toKey) {
					replaceTop(toKey);
				}
				return 'none';
			}

			if (type === 'link' || type === 'goto' || type === 'enter' || type === 'form') {
				if (pendingReplace && type === 'goto') {
					pendingReplace = false;
					replaceTop(toKey);
					return 'backward';
				}
				pendingReplace = false;
				return pushEntry(toKey);
			}

			return 'none';
		},

		previousPath(): string | null {
			return stack.length > 1 ? (stack[stack.length - 2] ?? null) : null;
		},

		canGoBack(): boolean {
			return stack.length > 1;
		},

		consumeDirection(): NavDirection | null {
			const dir = pendingDirection;
			pendingDirection = null;
			return dir;
		},

		async goBack(fallbackHref = '/'): Promise<void> {
			if (stack.length > 1) {
				pendingDirection = 'backward';
				historyBack();
				return;
			}
			pendingDirection = 'backward';
			pendingReplace = true;
			replaceTop(fallbackHref);
			await replaceGoto(fallbackHref);
		},

		async replaceBack(fallbackHref = '/'): Promise<void> {
			const target = stack.length > 1 ? (stack[stack.length - 2] ?? fallbackHref) : fallbackHref;
			pendingDirection = 'backward';
			pendingReplace = true;
			if (stack.length > 1) {
				stack = stack.slice(0, -1);
			} else {
				replaceTop(target);
			}
			await replaceGoto(target);
		},

		replaceTop,

		reset(): void {
			stack = [];
			pendingDirection = null;
			pendingReplace = false;
		}
	};
}

export const navHistory = createNavHistory();
