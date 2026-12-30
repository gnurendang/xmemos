/*
 * Copyright (C) 2026 Xmemos Contributors
 *
 * This file is part of Xmemos.
 *
 * Xmemos is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * Xmemos is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Xmemos. If not, see https://www.gnu.org/licenses/.
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoAutoSaveController, type AutoSaveStatus } from './memo-autosave.ts';

describe('MemoAutoSaveController', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('coalesces rapid input events into a single persist call', async () => {
		const persist = vi.fn(async () => {});
		const statuses: AutoSaveStatus[] = [];
		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: (status) => statuses.push(status)
		});

		controller.schedule('input', 10);
		await vi.advanceTimersByTimeAsync(400);
		controller.schedule('input', 20);
		await vi.advanceTimersByTimeAsync(400);
		controller.schedule('input', 30);

		expect(persist).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(800);

		expect(persist).toHaveBeenCalledTimes(1);
		expect(statuses).toEqual(['saving', 'saved']);
	});

	it('uses a longer debounce for large content and shorter debounces for discrete/timestamp triggers', async () => {
		const persist = vi.fn(async () => {});
		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: () => {}
		});

		controller.schedule('input', 25_000);
		await vi.advanceTimersByTimeAsync(1499);
		expect(persist).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(persist).toHaveBeenCalledTimes(1);

		controller.schedule('discrete');
		await vi.advanceTimersByTimeAsync(200);
		expect(persist).toHaveBeenCalledTimes(2);

		controller.schedule('timestamp');
		await vi.advanceTimersByTimeAsync(400);
		expect(persist).toHaveBeenCalledTimes(3);
	});

	it('enforces single-flight mutex and runs one follow-up persist for mid-flight edits', async () => {
		let concurrent = 0;
		let maxConcurrent = 0;
		let resolveFirst: (() => void) | null = null;
		const persist = vi.fn(async () => {
			concurrent += 1;
			maxConcurrent = Math.max(maxConcurrent, concurrent);
			if (persist.mock.calls.length === 1) {
				await new Promise<void>((resolve) => {
					resolveFirst = resolve;
				});
			}
			concurrent -= 1;
		});

		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: () => {}
		});

		controller.schedule('input', 10);
		await vi.advanceTimersByTimeAsync(800);
		expect(persist).toHaveBeenCalledTimes(1);

		// Edit arrives while the first persist is still in flight
		controller.schedule('input', 15);
		const secondFlush = controller.flush();
		expect(persist).toHaveBeenCalledTimes(1);

		if (resolveFirst) (resolveFirst as () => void)();
		await secondFlush;

		expect(maxConcurrent).toBe(1);
		expect(persist).toHaveBeenCalledTimes(2);
	});

	it('cancels pending timer and waits for in-flight auto-save on manual save', async () => {
		const order: string[] = [];
		let resolveFirst: (() => void) | null = null;
		const persist = vi.fn(async () => {
			const call = persist.mock.calls.length;
			order.push(`start-${call}`);
			if (call === 1) {
				await new Promise<void>((resolve) => {
					resolveFirst = resolve;
				});
			}
			order.push(`end-${call}`);
		});

		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: () => {}
		});

		controller.schedule('input', 12);
		await vi.advanceTimersByTimeAsync(800);
		expect(order).toEqual(['start-1']);

		// Schedule a pending debounce timer, then trigger manual save while call 1 is in flight
		controller.schedule('input', 18);
		const manualPromise = controller.runManualSave();
		expect(order).toEqual(['start-1']);

		if (resolveFirst) (resolveFirst as () => void)();
		await manualPromise;

		expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
		// Ensure no stale timer fires afterward
		await vi.advanceTimersByTimeAsync(2000);
		expect(persist).toHaveBeenCalledTimes(2);
	});

	it('skips persist cleanly when canPersist returns false', async () => {
		const persist = vi.fn(async () => {});
		const statuses: AutoSaveStatus[] = [];
		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => false,
			persist,
			onStatusChange: (status) => statuses.push(status)
		});

		controller.schedule('input', 0);
		const ok = await controller.flush();

		expect(ok).toBe(false);
		expect(persist).not.toHaveBeenCalled();
		expect(statuses.at(-1)).toBe('idle');
	});

	it('reports error status and recovers on retry()', async () => {
		let shouldFail = true;
		const persist = vi.fn(async () => {
			if (shouldFail) throw new Error('disk full');
		});
		const events: Array<{ status: AutoSaveStatus; error?: string | null }> = [];
		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: (status, error) => events.push({ status, error })
		});

		controller.schedule('input', 5);
		const firstOk = await controller.flush();
		expect(firstOk).toBe(false);
		expect(controller.getStatus()).toBe('error');
		expect(events.at(-1)).toEqual({ status: 'error', error: 'disk full' });

		shouldFail = false;
		const retryOk = await controller.retry();
		expect(retryOk).toBe(true);
		expect(controller.getStatus()).toBe('saved');
		expect(persist).toHaveBeenCalledTimes(2);
	});

	it('cancels pending timer when toggled off via setEnabled(false)', async () => {
		const persist = vi.fn(async () => {});
		const statuses: AutoSaveStatus[] = [];
		const controller = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist,
			onStatusChange: (status) => statuses.push(status)
		});

		controller.schedule('input', 10);
		controller.setEnabled(false);

		await vi.advanceTimersByTimeAsync(2000);
		expect(persist).not.toHaveBeenCalled();
		expect(controller.getStatus()).toBe('off');
		expect(statuses.at(-1)).toBe('off');
	});

	it('serializes concurrent flush and manual save waiters behind an in-flight persist', async () => {
		let active = 0;
		let maxConcurrent = 0;
		let calls = 0;
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const ctrl = new MemoAutoSaveController({
			enabled: true,
			canPersist: () => true,
			persist: async () => {
				calls += 1;
				active += 1;
				maxConcurrent = Math.max(maxConcurrent, active);
				if (calls === 1) {
					await firstGate;
				}
				active -= 1;
			},
			onStatusChange: () => {}
		});

		ctrl.schedule('input', 5);
		const first = ctrl.flush();
		ctrl.schedule('input', 12);
		const secondFlush = ctrl.flush();
		const manual = ctrl.runManualSave();

		releaseFirst();
		await Promise.all([first, secondFlush, manual]);

		expect(maxConcurrent).toBe(1);
		expect(calls).toBeGreaterThanOrEqual(2);
	});
});
