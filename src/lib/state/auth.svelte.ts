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

import { authApi } from '#lib/api/auth.ts';
import { shouldAutoHealBiometric, shouldTriggerAppLock } from '#lib/state/auth-lock.ts';
import { themeState } from '#lib/state/theme.svelte.ts';
import type { User, UserLockConfig } from '#lib/types/user.ts';
import { supportsAndroidBiometric } from '#lib/utils/platform.ts';

const AUTH_SNAPSHOT_KEY = 'xmemos.auth_snapshot.v1';
const MEMO_SNAPSHOT_PREFIX = 'xmemos.memo_snapshot.v1.';

interface AuthSnapshot {
	hasHost: boolean;
	disallowUserRegistration: boolean;
	currentUser: User | null;
}

function clearAllCachedSnapshots(): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.removeItem(AUTH_SNAPSHOT_KEY);
		const keysToRemove: string[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k && k.startsWith(MEMO_SNAPSHOT_PREFIX)) {
				keysToRemove.push(k);
			}
		}
		for (const k of keysToRemove) {
			localStorage.removeItem(k);
		}
	} catch {
		// Ignore storage access errors
	}
}

class AuthState {
	initialized = $state(false);
	hasHost = $state(false);
	disallowUserRegistration = $state(false);
	currentUser = $state<User | null>(null);
	lockConfig = $state<UserLockConfig | null>(null);
	localUsers = $state<User[]>([]);
	requirePasswordAfterSignOut = $state(false);
	isLocked = $state(false);
	biometricAvailable = $state<boolean>(false);
	biometricUnavailableReason = $state<string | null>(null);
	private initialLockChecked = false;

	isAuthenticated = $derived(this.currentUser !== null);
	isHost = $derived(this.currentUser?.role === 'HOST');
	isAdminOrHost = $derived(
		this.currentUser?.role === 'HOST' || this.currentUser?.role === 'ADMIN'
	);

	hydrateFromCache(): void {
		if (typeof window === 'undefined' || this.initialized) return;
		try {
			const raw = localStorage.getItem(AUTH_SNAPSHOT_KEY);
			if (!raw) return;
			const snap = JSON.parse(raw) as Partial<AuthSnapshot>;
			if (typeof snap.hasHost === 'boolean') this.hasHost = snap.hasHost;
			if (typeof snap.disallowUserRegistration === 'boolean') {
				this.disallowUserRegistration = snap.disallowUserRegistration;
			}
			if (snap.currentUser && typeof snap.currentUser.id === 'number') {
				this.currentUser = snap.currentUser;
				this.initialized = true;
				themeState.syncForAccount(snap.currentUser.id);
			}
		} catch {
			// Ignore malformed snapshot
		}
	}

	private persistSnapshot(): void {
		if (typeof window === 'undefined') return;
		try {
			if (!this.currentUser) {
				clearAllCachedSnapshots();
				return;
			}
			const snap: AuthSnapshot = {
				hasHost: this.hasHost,
				disallowUserRegistration: this.disallowUserRegistration,
				currentUser: this.currentUser
			};
			localStorage.setItem(AUTH_SNAPSHOT_KEY, JSON.stringify(snap));
		} catch {
			// Ignore storage quota errors
		}
	}

	async checkBiometricStatus(): Promise<boolean> {
		if (!supportsAndroidBiometric()) {
			this.biometricAvailable = false;
			this.biometricUnavailableReason = null;
			return false;
		}
		try {
			const res = await authApi.checkBiometricAvailable();
			this.biometricAvailable = Boolean(res.available);
			this.biometricUnavailableReason = res.available ? null : (res.reason ?? null);
			return this.biometricAvailable;
		} catch {
			this.biometricAvailable = false;
			this.biometricUnavailableReason = null;
			return false;
		}
	}

	async refresh(): Promise<void> {
		try {
			const status = await authApi.getStatus();
			const isAndroid = supportsAndroidBiometric();
			this.hasHost = status.hasHost;
			this.disallowUserRegistration = status.disallowUserRegistration;
			this.currentUser = status.currentUser;
			this.lockConfig = status.lockConfig;
			this.localUsers = status.localUsers;
			this.requirePasswordAfterSignOut = status.requirePasswordAfterSignOut;
			if (isAndroid && Boolean(status.lockConfig?.biometricEnabled)) {
				await this.checkBiometricStatus();
			} else {
				this.biometricAvailable = false;
				this.biometricUnavailableReason = null;
			}
			let effectiveConfig = status.lockConfig;
			if (
				status.currentUser &&
				shouldAutoHealBiometric(status.lockConfig, this.biometricAvailable, isAndroid)
			) {
				effectiveConfig = status.lockConfig ? { ...status.lockConfig, biometricEnabled: false } : null;
				this.lockConfig = effectiveConfig;
				authApi
					.setLockConfig({
						pin: null,
						clearPin: false,
						biometricEnabled: false,
						requireUnlockOnSwitch: Boolean(status.lockConfig?.requireUnlockOnSwitch)
					})
					.catch(() => {});
			}
			if (!this.initialLockChecked) {
				this.initialLockChecked = true;
				if (
					Boolean(status.currentUser) &&
					shouldTriggerAppLock(effectiveConfig, this.biometricAvailable, isAndroid)
				) {
					this.isLocked = true;
				}
			}
			this.persistSnapshot();
			themeState.syncForAccount(this.currentUser?.id ?? null);
		} catch {
			// Browser preview fallback when running outside Tauri runtime
			this.hasHost = false;
			this.currentUser = null;
			this.localUsers = [];
			this.requirePasswordAfterSignOut = false;
			this.biometricAvailable = false;
			this.biometricUnavailableReason = null;
			clearAllCachedSnapshots();
			themeState.syncForAccount(null);
		} finally {
			this.initialized = true;
		}
	}

	async setupHost(username: string, password: string, nickname?: string): Promise<User> {
		const user = await authApi.setupHost({ username, password, nickname });
		await this.refresh();
		return user;
	}

	async signIn(username: string, password: string): Promise<User> {
		const user = await authApi.signIn({ username, password });
		this.isLocked = false;
		await this.refresh();
		return user;
	}

	async signUp(username: string, password: string, nickname?: string): Promise<User> {
		const user = await authApi.signUp({ username, password, nickname });
		this.isLocked = false;
		await this.refresh();
		return user;
	}

	async signOut(): Promise<void> {
		clearAllCachedSnapshots();
		await authApi.signOut();
		this.isLocked = false;
		await this.refresh();
	}

	async switchAccount(payload: {
		userId: number;
		password?: string;
		pin?: string;
		biometricVerified?: boolean;
	}): Promise<User> {
		clearAllCachedSnapshots();
		const user = await authApi.switchAccount(payload);
		this.isLocked = false;
		await this.refresh();
		return user;
	}

	unlock(): void {
		this.isLocked = false;
	}

	lock(): void {
		const isAndroid = supportsAndroidBiometric();
		if (isAndroid && Boolean(this.lockConfig?.biometricEnabled)) {
			void this.checkBiometricStatus();
		}
		if (shouldTriggerAppLock(this.lockConfig, this.biometricAvailable, isAndroid)) {
			this.isLocked = true;
		}
	}
}

export const authState = new AuthState();
