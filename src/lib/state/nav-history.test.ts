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

import { describe, expect, it, vi } from 'vitest';
import { createNavHistory } from './nav-history.svelte';

describe('navHistory', () => {
	it('tracks forward navigation chain and steps back one level at a time (D -> C -> B -> A -> /)', async () => {
		const historyBack = vi.fn();
		const replaceGoto = vi.fn();
		const nav = createNavHistory({ historyBack, replaceGoto });

		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();

		expect(nav.track('/', 'enter')).toBe('forward');
		expect(nav.consumeDirection()).toBe('forward');
		expect(nav.consumeDirection()).toBeNull();
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();

		expect(nav.track('/memo/A', 'link')).toBe('forward');
		expect(nav.track('/memo/B', 'link')).toBe('forward');
		expect(nav.track('/memo/C', 'goto')).toBe('forward');
		expect(nav.track('/memo/D', 'form')).toBe('forward');

		expect(nav.canGoBack()).toBe(true);
		expect(nav.previousPath()).toBe('/memo/C');

		// Step back: D -> C
		await nav.goBack('/');
		expect(historyBack).toHaveBeenCalledTimes(1);
		expect(replaceGoto).not.toHaveBeenCalled();
		expect(nav.consumeDirection()).toBe('backward');
		expect(nav.track('/memo/C', 'popstate', -1)).toBe('backward');
		expect(nav.previousPath()).toBe('/memo/B');

		// Step back: C -> B
		await nav.goBack('/');
		expect(nav.track('/memo/B', 'popstate', -1)).toBe('backward');
		expect(nav.previousPath()).toBe('/memo/A');

		// Step back: B -> A
		await nav.goBack('/');
		expect(nav.track('/memo/A', 'popstate', -1)).toBe('backward');
		expect(nav.previousPath()).toBe('/');

		// Step back: A -> /
		await nav.goBack('/');
		expect(nav.track('/', 'popstate', -1)).toBe('backward');
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();
		expect(historyBack).toHaveBeenCalledTimes(4);
		expect(replaceGoto).not.toHaveBeenCalled();
	});

	it('uses replaceGoto on deep link when stack has only 1 entry and avoids loops', async () => {
		const historyBack = vi.fn();
		const replaceGoto = vi.fn();
		const nav = createNavHistory({ historyBack, replaceGoto });

		expect(nav.track('/memo/C', 'enter')).toBe('forward');
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();

		await nav.goBack('/');
		expect(historyBack).not.toHaveBeenCalled();
		expect(replaceGoto).toHaveBeenCalledTimes(1);
		expect(replaceGoto).toHaveBeenCalledWith('/');
		expect(nav.consumeDirection()).toBe('backward');
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();
	});

	it('handles popstate delta -1 cleanly and guards against empty stack', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		nav.track('/', 'enter');
		nav.track('/memo/A', 'link');
		nav.track('/memo/B', 'link');

		expect(nav.track('/memo/A', 'popstate', -1)).toBe('backward');
		expect(nav.consumeDirection()).toBe('backward');
		expect(nav.previousPath()).toBe('/');

		// Overshooting negative delta keeps toKey so stack never empties
		expect(nav.track('/memo/Z', 'popstate', -5)).toBe('backward');
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();
	});

	it('handles popstate forward delta and syncs top when delta is null/0', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		nav.track('/', 'enter');
		expect(nav.track('/memo/A', 'popstate', 1)).toBe('forward');
		expect(nav.consumeDirection()).toBe('forward');
		expect(nav.previousPath()).toBe('/');

		// Duplicate top on positive delta is ignored
		expect(nav.track('/memo/A', 'popstate', 1)).toBe('none');

		// Null delta syncs top without changing stack length
		expect(nav.track('/memo/B', 'popstate', null)).toBe('none');
		expect(nav.previousPath()).toBe('/');
	});

	it('preserves /archived as previousPath when returning from nested memo comment', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		nav.track('/archived', 'enter');
		nav.track('/memo/A', 'link');
		nav.track('/memo/B', 'link');
		expect(nav.previousPath()).toBe('/memo/A');

		nav.track('/memo/A', 'popstate', -1);
		expect(nav.previousPath()).toBe('/archived');
	});

	it('ignores empty paths, /auth, /sticky/*, and deduplicates consecutive identical paths', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		expect(nav.track('', 'enter')).toBe('none');
		expect(nav.track('/auth', 'goto')).toBe('none');
		expect(nav.track('/auth?next=/', 'link')).toBe('none');
		expect(nav.track('/sticky/123', 'link')).toBe('none');
		expect(nav.track('/sticky/abc-def', 'goto')).toBe('none');
		expect(nav.canGoBack()).toBe(false);

		expect(nav.track('/', 'enter')).toBe('forward');
		expect(nav.track('/', 'link')).toBe('none');
		expect(nav.track('/memo/A', 'link')).toBe('forward');
		expect(nav.track('/memo/A', 'goto')).toBe('none');
		expect(nav.previousPath()).toBe('/');
	});

	it('supports replaceTop and reset', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		nav.track('/archived', 'enter');
		nav.track('/memo/A', 'link');
		nav.replaceTop('/memo/B');
		expect(nav.previousPath()).toBe('/archived');

		// When stack is empty, replaceTop seeds it cleanly
		nav.reset();
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();
		expect(nav.consumeDirection()).toBeNull();

		nav.replaceTop('/inbox');
		expect(nav.canGoBack()).toBe(false);
		nav.track('/memo/C', 'link');
		expect(nav.previousPath()).toBe('/inbox');
	});

	it('caps history stack at 100 entries by dropping the oldest', () => {
		const nav = createNavHistory({ historyBack: vi.fn(), replaceGoto: vi.fn() });

		for (let i = 0; i < 120; i++) {
			nav.track(`/memo/${i}`, i === 0 ? 'enter' : 'link');
		}

		expect(nav.previousPath()).toBe('/memo/118');

		// Stepping back 99 times should reach index 20 (100 entries total: 20..119)
		for (let i = 118; i >= 20; i--) {
			nav.track(`/memo/${i}`, 'popstate', -1);
		}
		expect(nav.canGoBack()).toBe(false);
		expect(nav.previousPath()).toBeNull();
	});

	it('replaceBack on archive/delete keeps stack synced without pushing duplicate on afterNavigate', async () => {
		const replaceCalls: string[] = [];
		const nav = createNavHistory({
			replaceGoto: (href) => {
				replaceCalls.push(href);
			}
		});

		nav.track('/', 'enter');
		nav.track('/memo/A', 'link');
		nav.track('/memo/B', 'link');

		await nav.replaceBack('/');
		expect(replaceCalls).toEqual(['/memo/A']);

		// Simulate SvelteKit afterNavigate firing type === 'goto' after goto(..., { replace: true })
		const dir = nav.track('/memo/A', 'goto', null);
		expect(dir).toBe('backward');
		expect(nav.previousPath()).toBe('/');
		expect(nav.canGoBack()).toBe(true);
	});
});
