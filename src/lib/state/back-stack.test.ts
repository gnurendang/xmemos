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

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backStack } from './back-stack.svelte';

beforeEach(() => {
	backStack.resetForTest();
});

describe('backStack', () => {
	it('returns false when stack is empty', () => {
		expect(backStack.hasActiveHandlers()).toBe(false);
		expect(backStack.handleBackPress(1000)).toBe(false);
	});

	it('dispatches in descending priority order (100 > 90 > 80 > 60 > 40)', () => {
		const calls: string[] = [];
		const priorities: Array<[string, number]> = [
			['drawer', 40],
			['editor', 60],
			['sheet', 80],
			['lightbox', 90],
			['confirm-delete', 100]
		];

		for (const [id, priority] of priorities) {
			backStack.register({
				id,
				priority,
				handle: () => {
					calls.push(id);
					return false;
				}
			});
		}

		expect(backStack.hasActiveHandlers()).toBe(true);
		expect(backStack.handleBackPress(1000)).toBe(false);
		expect(calls).toEqual(['confirm-delete', 'lightbox', 'sheet', 'editor', 'drawer']);
	});

	it('uses LIFO order for handlers with the same priority', () => {
		const order: string[] = [];
		backStack.register({
			id: 'first',
			priority: 80,
			handle: () => {
				order.push('first');
				return false;
			}
		});
		backStack.register({
			id: 'second',
			priority: 80,
			handle: () => {
				order.push('second');
				return false;
			}
		});

		backStack.handleBackPress(1000);
		expect(order).toEqual(['second', 'first']);
	});

	it('replaces an existing entry with the same id and keeps unregister idempotent', () => {
		const oldHandle = vi.fn(() => true);
		const newHandle = vi.fn(() => true);

		const unregisterOld = backStack.register({ id: 'memo-editor', priority: 60, handle: oldHandle });
		const unregisterNew = backStack.register({ id: 'memo-editor', priority: 60, handle: newHandle });

		unregisterOld();
		unregisterOld();

		expect(backStack.handleBackPress(1000)).toBe(true);
		expect(oldHandle).not.toHaveBeenCalled();
		expect(newHandle).toHaveBeenCalledTimes(1);

		unregisterNew();
		unregisterNew();
		expect(backStack.hasActiveHandlers()).toBe(false);
	});

	it('absorbs rapid 2x/3x/4x back presses inside 180ms debounce and steps one layer after >= 180ms', () => {
		let layer = 2;
		const unregister = backStack.register({
			id: 'memo-editor',
			priority: 60,
			handle: () => {
				layer -= 1;
				if (layer <= 0) unregister();
				return true;
			}
		});

		// Tap 1 consumes layer 2 -> 1
		expect(backStack.handleBackPress(1000)).toBe(true);
		expect(layer).toBe(1);

		// Rapid taps 2x/3x/4x within 180ms are absorbed without dismissing the next layer
		expect(backStack.handleBackPress(1050)).toBe(true);
		expect(backStack.handleBackPress(1120)).toBe(true);
		expect(backStack.handleBackPress(1179)).toBe(true);
		expect(layer).toBe(1);

		// After >= 180ms, next layer steps down cleanly
		expect(backStack.handleBackPress(1180)).toBe(true);
		expect(layer).toBe(0);
		expect(backStack.hasActiveHandlers()).toBe(false);

		// Once stack is empty, back falls through to caller
		expect(backStack.handleBackPress(1190)).toBe(false);
	});

	it('falls through to lower-priority handler when higher-priority handler returns false', () => {
		const high = vi.fn(() => false);
		const low = vi.fn(() => true);

		backStack.register({ id: 'high', priority: 90, handle: high });
		backStack.register({ id: 'low', priority: 60, handle: low });

		expect(backStack.handleBackPress(2000)).toBe(true);
		expect(high).toHaveBeenCalledTimes(1);
		expect(low).toHaveBeenCalledTimes(1);
	});
});
