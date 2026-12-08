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

import type { InboxItem } from '#lib/types/inbox.ts';
import type { MemoView } from '#lib/types/memo.ts';
import type { Resource } from '#lib/types/resource.ts';

const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry<T> {
	data: T;
	ts: number;
}

/**
 * Lightweight, TTL-bounded in-memory SWR cache for tab routes (/explore, /review, /resources,
 * /archived, /inbox). Eliminates skeleton flashes and IPC wait delays on Android & Desktop
 * tab switches while revalidating silently in the background and invalidating immediately
 * on event-driven memo mutations. Scoped strictly by active userId.
 */
class TabCacheState {
	private ownerId: number | null = null;
	private exploreEntry: CacheEntry<MemoView[]> | null = null;
	private reviewEntry: CacheEntry<MemoView[]> | null = null;
	private resourceEntry: CacheEntry<Resource[]> | null = null;
	private archivedEntry: CacheEntry<MemoView[]> | null = null;
	private inboxEntry: CacheEntry<InboxItem[]> | null = null;

	private syncOwner(userId: number | null): void {
		if (this.ownerId !== userId) {
			this.ownerId = userId;
			this.exploreEntry = null;
			this.reviewEntry = null;
			this.resourceEntry = null;
			this.archivedEntry = null;
			this.inboxEntry = null;
		}
	}

	private readFresh<T>(entry: CacheEntry<T> | null): T | null {
		if (!entry) return null;
		if (Date.now() - entry.ts > CACHE_TTL_MS) return null;
		return entry.data;
	}

	getExplore(userId: number | null): MemoView[] | null {
		this.syncOwner(userId);
		return this.readFresh(this.exploreEntry);
	}

	setExplore(userId: number | null, items: MemoView[]): void {
		this.syncOwner(userId);
		this.exploreEntry = { data: items.slice(0, 60), ts: Date.now() };
	}

	getReview(userId: number | null): MemoView[] | null {
		this.syncOwner(userId);
		return this.readFresh(this.reviewEntry);
	}

	setReview(userId: number | null, items: MemoView[]): void {
		this.syncOwner(userId);
		this.reviewEntry = { data: items.slice(0, 500), ts: Date.now() };
	}

	getResources(userId: number | null): Resource[] | null {
		this.syncOwner(userId);
		return this.readFresh(this.resourceEntry);
	}

	setResources(userId: number | null, items: Resource[]): void {
		this.syncOwner(userId);
		this.resourceEntry = { data: items.slice(0, 200), ts: Date.now() };
	}

	getArchived(userId: number | null): MemoView[] | null {
		this.syncOwner(userId);
		return this.readFresh(this.archivedEntry);
	}

	setArchived(userId: number | null, items: MemoView[]): void {
		this.syncOwner(userId);
		this.archivedEntry = { data: items.slice(0, 60), ts: Date.now() };
	}

	getInbox(userId: number | null): InboxItem[] | null {
		this.syncOwner(userId);
		return this.readFresh(this.inboxEntry);
	}

	setInbox(userId: number | null, items: InboxItem[]): void {
		this.syncOwner(userId);
		this.inboxEntry = { data: items.slice(0, 60), ts: Date.now() };
	}

	invalidateMemos(): void {
		this.exploreEntry = null;
		this.reviewEntry = null;
		this.archivedEntry = null;
	}

	clear(): void {
		this.ownerId = null;
		this.exploreEntry = null;
		this.reviewEntry = null;
		this.resourceEntry = null;
		this.archivedEntry = null;
		this.inboxEntry = null;
	}
}

export const tabCacheState = new TabCacheState();
