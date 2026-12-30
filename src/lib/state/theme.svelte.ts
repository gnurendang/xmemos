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

import { systemApi } from '#lib/api/system.ts';

export type ThemeMode = 'system' | 'light' | 'dark';
export type GlassIntensity = 'liquid' | 'subtle' | 'solid';
export type DensityMode = 'comfortable' | 'compact';
export type AccentTheme =
	| 'blue'
	| 'indigo'
	| 'purple'
	| 'rose'
	| 'orange'
	| 'emerald'
	| 'teal'
	| 'graphite';

export const ACCENT_THEMES: ReadonlyArray<{
	id: AccentTheme;
	swatchLight: string;
	swatchDark: string;
}> = [
	{ id: 'blue', swatchLight: '#0066cc', swatchDark: '#0a84ff' },
	{ id: 'indigo', swatchLight: '#4f46e5', swatchDark: '#6366f1' },
	{ id: 'purple', swatchLight: '#7c3aed', swatchDark: '#a855f7' },
	{ id: 'rose', swatchLight: '#e11d48', swatchDark: '#f43f5e' },
	{ id: 'orange', swatchLight: '#c2410c', swatchDark: '#f97316' },
	{ id: 'emerald', swatchLight: '#047857', swatchDark: '#10b981' },
	{ id: 'teal', swatchLight: '#0f766e', swatchDark: '#14b8a6' },
	{ id: 'graphite', swatchLight: '#334155', swatchDark: '#94a3b8' }
];

export function isValidAccentTheme(value: unknown): value is AccentTheme {
	return (
		value === 'blue' ||
		value === 'indigo' ||
		value === 'purple' ||
		value === 'rose' ||
		value === 'orange' ||
		value === 'emerald' ||
		value === 'teal' ||
		value === 'graphite'
	);
}

const ACCENT_ACTIVE_STORAGE_KEY = 'xmemos.accent.active';

function accentLocalStorageKey(userId: number | null): string {
	return userId !== null ? `xmemos.accent.u.${userId}` : 'xmemos.accent.guest';
}

function accentDbPrefKey(userId: number | null): string {
	return userId !== null ? `accent_theme:user:${userId}` : 'accent_theme:guest';
}

class ThemeState {
	mode = $state<ThemeMode>('system');
	glass = $state<GlassIntensity>('liquid');
	density = $state<DensityMode>('comfortable');
	accent = $state<AccentTheme>('blue');
	systemPrefersDark = $state(false);
	private activeAccountId: number | null = null;
	private lastSyncedAccountKey: string | null = null;
	private accentSyncSeq = 0;
	private initialized = false;
	private lastAppliedWindowDark: boolean | null = null;
	private mediaQuery: MediaQueryList | null = null;
	private mediaListener: ((e: MediaQueryListEvent) => void) | null = null;

	isDark = $derived(
		this.mode === 'dark' || (this.mode === 'system' && this.systemPrefersDark)
	);

	init(): void {
		if (typeof window === 'undefined' || this.initialized) return;
		this.initialized = true;

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		this.mediaQuery = mq;
		this.systemPrefersDark = mq.matches;
		this.mediaListener = (e: MediaQueryListEvent) => {
			this.systemPrefersDark = e.matches;
			this.applyToDom();
		};
		mq.addEventListener('change', this.mediaListener);

		try {
			const storedMode = localStorage.getItem('xmemos.theme');
			const storedGlass = localStorage.getItem('xmemos.glass');
			const storedDensity = localStorage.getItem('xmemos.density');
			const storedAccent = localStorage.getItem(ACCENT_ACTIVE_STORAGE_KEY);
			if (storedMode === 'system' || storedMode === 'light' || storedMode === 'dark') {
				this.mode = storedMode;
			}
			if (storedGlass === 'liquid' || storedGlass === 'subtle' || storedGlass === 'solid') {
				this.glass = storedGlass;
			}
			if (storedDensity === 'comfortable' || storedDensity === 'compact') {
				this.density = storedDensity;
			}
			if (isValidAccentTheme(storedAccent)) {
				this.accent = storedAccent;
			}
		} catch {
			// Storage unavailable
		}
		this.applyToDom();

		// Defer xmemos_local.db preference sync until idle so critical auth/timeline IPC never contends
		const syncPrefs = () => {
			void Promise.all([
				systemApi.getLocalPref('theme_mode').catch(() => null),
				systemApi.getLocalPref('glass_intensity').catch(() => null),
				systemApi.getLocalPref('density_mode').catch(() => null)
			]).then(([m, g, d]) => {
				if (m === 'system' || m === 'light' || m === 'dark') this.mode = m;
				if (g === 'liquid' || g === 'subtle' || g === 'solid') this.glass = g;
				if (d === 'comfortable' || d === 'compact') this.density = d;
				this.applyToDom();
			});
		};
		if ('requestIdleCallback' in window) {
			window.requestIdleCallback(syncPrefs, { timeout: 400 });
		} else {
			setTimeout(syncPrefs, 80);
		}
	}

	/**
	 * Loads and applies the isolated Accent Color Theme for the active user account
	 * (or Guest when signed out). Uses a monotonic sequence guard so rapid account switches
	 * never race or overwrite another account's saved theme.
	 */
	syncForAccount(userId: number | null, force = false): void {
		const accountKey = accentDbPrefKey(userId);
		if (!force && this.lastSyncedAccountKey === accountKey) {
			return;
		}
		this.activeAccountId = userId;
		this.lastSyncedAccountKey = accountKey;
		const seq = ++this.accentSyncSeq;

		let cached: AccentTheme = 'blue';
		if (typeof window !== 'undefined') {
			try {
				const raw = localStorage.getItem(accentLocalStorageKey(userId));
				if (isValidAccentTheme(raw)) {
					cached = raw;
				}
				localStorage.setItem(ACCENT_ACTIVE_STORAGE_KEY, cached);
			} catch {
				// Ignore storage errors
			}
		}
		this.accent = cached;
		this.applyToDom();

		void systemApi
			.getLocalPref(accountKey)
			.then((val) => {
				if (seq !== this.accentSyncSeq || this.activeAccountId !== userId) return;
				const resolved: AccentTheme = isValidAccentTheme(val) ? val : cached;
				this.accent = resolved;
				if (typeof window !== 'undefined') {
					try {
						localStorage.setItem(accentLocalStorageKey(userId), resolved);
						localStorage.setItem(ACCENT_ACTIVE_STORAGE_KEY, resolved);
					} catch {
						// Ignore storage errors
					}
				}
				this.applyToDom();
			})
			.catch(() => {
				if (this.lastSyncedAccountKey === accountKey && this.activeAccountId === userId) {
					this.lastSyncedAccountKey = null;
				}
			});
	}

	async setAccent(next: AccentTheme, userId?: number | null): Promise<void> {
		if (!isValidAccentTheme(next)) return;
		const targetUserId = userId !== undefined ? userId : this.activeAccountId;
		this.activeAccountId = targetUserId;
		this.lastSyncedAccountKey = accentDbPrefKey(targetUserId);
		this.accentSyncSeq += 1;
		this.accent = next;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem(accentLocalStorageKey(targetUserId), next);
				localStorage.setItem(ACCENT_ACTIVE_STORAGE_KEY, next);
			} catch {
				// Ignore storage errors
			}
		}
		this.applyToDom();
		await systemApi.setLocalPref(accentDbPrefKey(targetUserId), next).catch(() => {});
	}

	async setMode(next: ThemeMode): Promise<void> {
		this.mode = next;
		try {
			localStorage.setItem('xmemos.theme', next);
		} catch {
			// Ignore storage error
		}
		this.applyToDom();
		await systemApi.setLocalPref('theme_mode', next).catch(() => {});
	}

	async setGlass(next: GlassIntensity): Promise<void> {
		this.glass = next;
		try {
			localStorage.setItem('xmemos.glass', next);
		} catch {
			// Ignore storage error
		}
		this.applyToDom();
		await systemApi.setLocalPref('glass_intensity', next).catch(() => {});
	}

	async setDensity(next: DensityMode): Promise<void> {
		this.density = next;
		try {
			localStorage.setItem('xmemos.density', next);
		} catch {
			// Ignore storage error
		}
		await systemApi.setLocalPref('density_mode', next).catch(() => {});
	}

	applyToDom(): void {
		if (typeof document === 'undefined') return;
		const root = document.documentElement;
		const dark = this.isDark;
		root.classList.toggle('dark', dark);
		root.dataset.glass = this.glass;
		root.dataset.accent = this.accent;
		root.style.colorScheme = dark ? 'dark' : 'light';
		if (this.lastAppliedWindowDark !== dark) {
			this.lastAppliedWindowDark = dark;
			void systemApi.setWindowThemeBg(dark).catch(() => {});
		}
	}
}

export const themeState = new ThemeState();
