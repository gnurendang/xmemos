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

import type { UserLockConfig } from '#lib/types/user.ts';

export function shouldTriggerAppLock(
	lockConfig: UserLockConfig | null | undefined,
	biometricAvailable: boolean,
	isAndroid: boolean
): boolean {
	void biometricAvailable;
	void isAndroid;
	// Biometric unlock requires an active PIN, so orphaned biometricEnabled alone never locks.
	return Boolean(lockConfig?.hasPin);
}

export function shouldAutoHealBiometric(
	lockConfig: UserLockConfig | null | undefined,
	biometricAvailable: boolean,
	isAndroid: boolean
): boolean {
	return (
		Boolean(lockConfig?.biometricEnabled) &&
		(!Boolean(lockConfig?.hasPin) || (isAndroid && !biometricAvailable))
	);
}

export function canUseBiometricUnlock(
	lockConfig: UserLockConfig | null | undefined,
	biometricAvailable: boolean,
	isAndroid: boolean
): boolean {
	return (
		isAndroid &&
		Boolean(lockConfig?.hasPin) &&
		Boolean(lockConfig?.biometricEnabled) &&
		biometricAvailable
	);
}
