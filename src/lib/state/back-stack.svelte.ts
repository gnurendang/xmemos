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

export interface BackHandlerEntry {
	id: string;
	priority: number;
	handle: () => boolean;
}

interface RegisteredEntry {
	entry: BackHandlerEntry;
	seq: number;
}

const ANTI_BOUNCE_MS = 180;

class BackStack {
	private entries: RegisteredEntry[] = [];
	private nextSeq = 0;
	private lastConsumedAt = -Infinity;

	register(entry: BackHandlerEntry): () => void {
		const record: RegisteredEntry = {
			entry,
			seq: this.nextSeq++
		};

		const existingIdx = this.entries.findIndex((item) => item.entry.id === entry.id);
		if (existingIdx !== -1) {
			this.entries.splice(existingIdx, 1);
		}
		this.entries.push(record);

		let removed = false;
		return () => {
			if (removed) return;
			removed = true;
			const idx = this.entries.indexOf(record);
			if (idx !== -1) {
				this.entries.splice(idx, 1);
			}
		};
	}

	handleBackPress(nowMs = Date.now()): boolean {
		if (this.entries.length === 0) return false;

		if (nowMs - this.lastConsumedAt < ANTI_BOUNCE_MS) {
			return true;
		}

		const ordered = [...this.entries].sort((a, b) => {
			if (b.entry.priority !== a.entry.priority) {
				return b.entry.priority - a.entry.priority;
			}
			return b.seq - a.seq;
		});

		for (const item of ordered) {
			if (item.entry.handle()) {
				this.lastConsumedAt = nowMs;
				return true;
			}
		}

		return false;
	}

	hasActiveHandlers(): boolean {
		return this.entries.length > 0;
	}

	resetForTest(): void {
		this.entries = [];
		this.nextSeq = 0;
		this.lastConsumedAt = -Infinity;
	}
}

export const backStack = new BackStack();

declare global {
	interface Window {
		__xmHandleAndroidBack?: () => boolean;
	}
}
