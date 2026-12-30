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

import { describe, expect, it } from 'vitest';
import type { UserLockConfig } from '#lib/types/user.ts';
import {
	canUseBiometricUnlock,
	shouldAutoHealBiometric,
	shouldTriggerAppLock
} from './auth-lock';

function cfg(
	hasPin: boolean,
	biometricEnabled: boolean,
	requireUnlockOnSwitch = false
): UserLockConfig {
	return {
		userId: 1,
		hasPin,
		biometricEnabled,
		requireUnlockOnSwitch
	};
}

describe('auth-lock truth table', () => {
	const cases: Array<{
		name: string;
		lockConfig: UserLockConfig | null | undefined;
		biometricAvailable: boolean;
		isAndroid: boolean;
		expectLock: boolean;
		expectHeal: boolean;
		expectBiometric: boolean;
	}> = [
		{
			name: 'null config on Android (bio available)',
			lockConfig: null,
			biometricAvailable: true,
			isAndroid: true,
			expectLock: false,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'undefined config on desktop',
			lockConfig: undefined,
			biometricAvailable: false,
			isAndroid: false,
			expectLock: false,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'no PIN, no bio on Android (bio available)',
			lockConfig: cfg(false, false),
			biometricAvailable: true,
			isAndroid: true,
			expectLock: false,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'no PIN, no bio on desktop',
			lockConfig: cfg(false, false),
			biometricAvailable: false,
			isAndroid: false,
			expectLock: false,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'orphaned bio without PIN on Android (bio available)',
			lockConfig: cfg(false, true, true),
			biometricAvailable: true,
			isAndroid: true,
			expectLock: false,
			expectHeal: true,
			expectBiometric: false
		},
		{
			name: 'orphaned bio without PIN on Android (bio unavailable)',
			lockConfig: cfg(false, true, true),
			biometricAvailable: false,
			isAndroid: true,
			expectLock: false,
			expectHeal: true,
			expectBiometric: false
		},
		{
			name: 'orphaned bio without PIN on desktop',
			lockConfig: cfg(false, true, false),
			biometricAvailable: false,
			isAndroid: false,
			expectLock: false,
			expectHeal: true,
			expectBiometric: false
		},
		{
			name: 'PIN only on Android (bio available)',
			lockConfig: cfg(true, false),
			biometricAvailable: true,
			isAndroid: true,
			expectLock: true,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'PIN only on Android (bio unavailable)',
			lockConfig: cfg(true, false),
			biometricAvailable: false,
			isAndroid: true,
			expectLock: true,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'PIN only on desktop',
			lockConfig: cfg(true, false),
			biometricAvailable: false,
			isAndroid: false,
			expectLock: true,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'PIN + bio on Android with bio available',
			lockConfig: cfg(true, true),
			biometricAvailable: true,
			isAndroid: true,
			expectLock: true,
			expectHeal: false,
			expectBiometric: true
		},
		{
			name: 'PIN + bio on Android when biometrics removed (locks via PIN, heals bio)',
			lockConfig: cfg(true, true, true),
			biometricAvailable: false,
			isAndroid: true,
			expectLock: true,
			expectHeal: true,
			expectBiometric: false
		},
		{
			name: 'PIN + bio on desktop (bio unavailable)',
			lockConfig: cfg(true, true),
			biometricAvailable: false,
			isAndroid: false,
			expectLock: true,
			expectHeal: false,
			expectBiometric: false
		},
		{
			name: 'PIN + bio on desktop (bio available flag ignored)',
			lockConfig: cfg(true, true),
			biometricAvailable: true,
			isAndroid: false,
			expectLock: true,
			expectHeal: false,
			expectBiometric: false
		}
	];

	for (const tc of cases) {
		it(tc.name, () => {
			expect(shouldTriggerAppLock(tc.lockConfig, tc.biometricAvailable, tc.isAndroid)).toBe(
				tc.expectLock
			);
			expect(shouldAutoHealBiometric(tc.lockConfig, tc.biometricAvailable, tc.isAndroid)).toBe(
				tc.expectHeal
			);
			expect(canUseBiometricUnlock(tc.lockConfig, tc.biometricAvailable, tc.isAndroid)).toBe(
				tc.expectBiometric
			);
		});
	}
});
