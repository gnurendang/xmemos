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

export type AutoSaveStatus = 'off' | 'idle' | 'saving' | 'saved' | 'error';

export type AutoSaveTrigger = 'input' | 'discrete' | 'timestamp';

export interface MemoAutoSaveOptions {
	enabled: boolean;
	canPersist: () => boolean;
	persist: () => Promise<void>;
	onStatusChange: (status: AutoSaveStatus, error?: string | null) => void;
	inputDebounceMs?: number;
	largeInputDebounceMs?: number;
	discreteDebounceMs?: number;
	timestampDebounceMs?: number;
}

const DEFAULT_INPUT_DEBOUNCE_MS = 800;
const DEFAULT_LARGE_INPUT_DEBOUNCE_MS = 1500;
const LARGE_CONTENT_THRESHOLD = 20_000;
const DEFAULT_DISCRETE_DEBOUNCE_MS = 200;
const DEFAULT_TIMESTAMP_DEBOUNCE_MS = 400;
const FOLLOW_UP_FLUSH_MS = 300;
const REENABLE_FLUSH_MS = 250;

export class MemoAutoSaveController {
	private enabled: boolean;
	private readonly canPersist: () => boolean;
	private readonly persist: () => Promise<void>;
	private readonly onStatusChange: (status: AutoSaveStatus, error?: string | null) => void;
	private readonly inputDebounceMs: number;
	private readonly largeInputDebounceMs: number;
	private readonly discreteDebounceMs: number;
	private readonly timestampDebounceMs: number;

	private status: AutoSaveStatus;
	private revision = 0;
	private savedRevision = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private inFlight: Promise<boolean> | null = null;

	constructor(options: MemoAutoSaveOptions) {
		this.enabled = options.enabled;
		this.canPersist = options.canPersist;
		this.persist = options.persist;
		this.onStatusChange = options.onStatusChange;
		this.inputDebounceMs = options.inputDebounceMs ?? DEFAULT_INPUT_DEBOUNCE_MS;
		this.largeInputDebounceMs = options.largeInputDebounceMs ?? DEFAULT_LARGE_INPUT_DEBOUNCE_MS;
		this.discreteDebounceMs = options.discreteDebounceMs ?? DEFAULT_DISCRETE_DEBOUNCE_MS;
		this.timestampDebounceMs = options.timestampDebounceMs ?? DEFAULT_TIMESTAMP_DEBOUNCE_MS;
		this.status = this.enabled ? 'idle' : 'off';
	}

	private clearTimer(): void {
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	}

	private setStatus(status: AutoSaveStatus, error: string | null = null): void {
		this.status = status;
		this.onStatusChange(status, error);
	}

	private getDebounceMs(trigger: AutoSaveTrigger, contentLength: number): number {
		if (trigger === 'discrete') return this.discreteDebounceMs;
		if (trigger === 'timestamp') return this.timestampDebounceMs;
		return contentLength >= LARGE_CONTENT_THRESHOLD
			? this.largeInputDebounceMs
			: this.inputDebounceMs;
	}

	public getStatus(): AutoSaveStatus {
		return this.status;
	}

	public isEnabled(): boolean {
		return this.enabled;
	}

	public hasUnsavedChanges(): boolean {
		return this.revision > this.savedRevision;
	}

	public schedule(trigger: AutoSaveTrigger, contentLength = 0): void {
		this.revision += 1;
		if (!this.enabled) return;
		this.clearTimer();
		const delay = this.getDebounceMs(trigger, contentLength);
		this.timer = setTimeout(() => {
			this.timer = null;
			void this.flush();
		}, delay);
	}

	public async flush(): Promise<boolean> {
		this.clearTimer();
		while (this.inFlight !== null) {
			await this.inFlight;
		}
		if (this.revision === this.savedRevision) {
			return true;
		}
		if (!this.canPersist()) {
			this.setStatus(this.enabled ? 'idle' : 'off', null);
			return false;
		}
		const targetRevision = this.revision;
		const run = (async (): Promise<boolean> => {
			this.setStatus('saving', null);
			try {
				await this.persist();
				this.savedRevision = Math.max(this.savedRevision, targetRevision);
				this.setStatus(this.enabled ? 'saved' : 'off', null);
				return true;
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				this.setStatus('error', message);
				return false;
			} finally {
				this.inFlight = null;
				if (this.revision > targetRevision && this.enabled && this.status !== 'error') {
					this.clearTimer();
					this.timer = setTimeout(() => {
						this.timer = null;
						void this.flush();
					}, FOLLOW_UP_FLUSH_MS);
				}
			}
		})();
		this.inFlight = run;
		return run;
	}

	public async runManualSave(): Promise<void> {
		this.clearTimer();
		while (this.inFlight !== null) {
			await this.inFlight;
		}
		const targetRevision = this.revision;
		const run = (async (): Promise<void> => {
			this.setStatus('saving', null);
			try {
				await this.persist();
				this.savedRevision = Math.max(this.savedRevision, targetRevision);
				this.setStatus(this.enabled ? 'saved' : 'off', null);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				this.setStatus('error', message);
				throw err;
			} finally {
				this.inFlight = null;
			}
		})();
		this.inFlight = run.then(
			() => true,
			() => false
		);
		await run;
	}

	public async retry(): Promise<boolean> {
		if (this.status !== 'error') {
			return true;
		}
		return this.flush();
	}

	public cancel(): void {
		this.clearTimer();
	}

	public setEnabled(next: boolean): void {
		this.enabled = next;
		if (!next) {
			this.clearTimer();
			this.setStatus('off', null);
			return;
		}
		this.setStatus('idle', null);
		if (this.revision > this.savedRevision && this.canPersist()) {
			this.clearTimer();
			this.timer = setTimeout(() => {
				this.timer = null;
				void this.flush();
			}, REENABLE_FLUSH_MS);
		}
	}

	public reset(enabled = this.enabled): void {
		this.clearTimer();
		this.enabled = enabled;
		this.revision = 0;
		this.savedRevision = 0;
		this.setStatus(enabled ? 'idle' : 'off', null);
	}
}
