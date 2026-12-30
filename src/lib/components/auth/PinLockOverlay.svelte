<!--
  Copyright (C) 2026 Xmemos Contributors

  This file is part of Xmemos.

  Xmemos is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  Xmemos is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with Xmemos. If not, see https://www.gnu.org/licenses/.

  SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script lang="ts">
	import { Button } from 'konsta/svelte';
	import { Fingerprint, Lock } from 'lucide-svelte';

	import { authApi } from '#lib/api/auth.ts';
	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { canUseBiometricUnlock } from '#lib/state/auth-lock.ts';
	import { authState } from '#lib/state/auth.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import { scrollFieldIntoSafeView } from '#lib/utils/keyboard.svelte.ts';
	import { handlePinKeydown, isValidSixDigitPin, PIN_LENGTH, PIN_PATTERN, sanitizePinInput } from '#lib/utils/pin.ts';
	import { supportsAndroidBiometric } from '#lib/utils/platform.ts';

	let pin = $state('');
	let password = $state('');
	let mode = $state<'pin' | 'password'>('pin');
	let checking = $state(false);
	let errorMsg = $state('');
	let biometricDisabledRuntime = $state(false);

	const hasPin = $derived(Boolean(authState.lockConfig?.hasPin));
	const canTryBiometric = $derived(
		canUseBiometricUnlock(
			authState.lockConfig,
			authState.biometricAvailable,
			supportsAndroidBiometric()
		) && !biometricDisabledRuntime
	);

	// Auto-fallback to account password for legacy biometric-only lock configs.
	$effect(() => {
		if (!hasPin) {
			mode = 'password';
		}
	});

	function handlePinInput(e: Event): void {
		const input = e.currentTarget as HTMLInputElement;
		const clean = sanitizePinInput(input.value);
		if (input.value !== clean) {
			input.value = clean;
		}
		pin = clean;
		if (errorMsg) errorMsg = '';
	}

	function handlePasswordInput(e: Event): void {
		password = (e.currentTarget as HTMLInputElement).value;
		if (errorMsg) errorMsg = '';
	}

	function toggleMode(): void {
		mode = mode === 'pin' ? 'password' : 'pin';
		errorMsg = '';
	}

	async function unlockWithPin(e?: SubmitEvent): Promise<void> {
		e?.preventDefault();
		if (checking) return;
		const cleanPin = sanitizePinInput(pin);
		pin = cleanPin;
		if (!isValidSixDigitPin(cleanPin)) {
			errorMsg = i18n.t('account.pinInvalidLength');
			toastState.show(errorMsg, 'info');
			return;
		}
		checking = true;
		errorMsg = '';
		try {
			const ok = await authApi.verifyPin(cleanPin);
			if (ok) {
				pin = '';
				password = '';
				errorMsg = '';
				authState.unlock();
			} else {
				errorMsg = i18n.t('pin.invalid');
				toastState.show(errorMsg, 'error');
				pin = '';
			}
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : i18n.t('pin.invalid');
			toastState.show(errorMsg, 'error');
		} finally {
			checking = false;
		}
	}

	async function unlockWithPassword(e?: SubmitEvent): Promise<void> {
		e?.preventDefault();
		if (checking || !password) return;
		checking = true;
		errorMsg = '';
		try {
			const ok = await authApi.verifyPassword(password);
			if (ok) {
				pin = '';
				password = '';
				errorMsg = '';
				authState.unlock();
			} else {
				errorMsg = i18n.t('pin.invalidPassword');
				toastState.show(errorMsg, 'error');
				password = '';
			}
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : i18n.t('pin.invalidPassword');
			toastState.show(errorMsg, 'error');
		} finally {
			checking = false;
		}
	}

	async function unlockWithBiometric(): Promise<void> {
		if (!canTryBiometric) return;
		errorMsg = '';
		try {
			const res = await authApi.authenticateBiometric({
				title: i18n.t('pin.title'),
				subtitle: `@${authState.currentUser?.username ?? ''}`,
				negativeButtonText: hasPin ? i18n.t('pin.usePin') : i18n.t('pin.usePassword')
			});
			if (res.authenticated) {
				pin = '';
				password = '';
				errorMsg = '';
				authState.unlock();
			} else {
				if (res.unavailable) {
					biometricDisabledRuntime = true;
					mode = hasPin ? 'pin' : 'password';
				}
				errorMsg = res.message || i18n.t('pin.biometricUnavailable');
			}
		} catch (err) {
			biometricDisabledRuntime = true;
			mode = hasPin ? 'pin' : 'password';
			errorMsg = err instanceof Error ? err.message : i18n.t('pin.biometricUnavailable');
			toastState.show(errorMsg, 'error');
		}
	}
</script>

{#if authState.isLocked}
	<div
		class="fixed right-0 left-0 z-[72] flex items-center justify-center overflow-y-auto bg-black/75 p-6"
		style="top: var(--xm-vvt, 0px); height: var(--xm-vvh, 100dvh);"
		role="dialog"
		aria-modal="true"
		aria-labelledby="pin-lock-heading"
	>
		<div class="xm-kb-sheet-panel w-full max-w-sm space-y-4 rounded-3xl p-6 text-center">
			<div
				class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] text-[var(--xm-accent)]"
			>
				<Lock class="h-7 w-7" aria-hidden="true" />
			</div>
			<div>
				<h2 id="pin-lock-heading" class="text-lg font-bold xm-text-primary">{i18n.t('pin.title')}</h2>
				<p class="mt-0.5 text-xs xm-text-muted">@{authState.currentUser?.username}</p>
			</div>

			{#if errorMsg}
				<p class="text-xs font-medium text-[#d70015] dark:text-[#ff453a]" role="alert">
					{errorMsg}
				</p>
			{/if}

			{#if hasPin && mode === 'pin'}
				<form class="space-y-3" novalidate onsubmit={unlockWithPin}>
					<label for="pin-lock-input" class="sr-only">{i18n.t('account.pinLabel')}</label>
					<input
						id="pin-lock-input"
						type="password"
						inputmode="numeric"
						enterkeyhint="done"
						pattern={PIN_PATTERN}
						autocomplete="one-time-code"
						maxlength={PIN_LENGTH}
						value={pin}
						onkeydown={handlePinKeydown}
						oninput={handlePinInput}
						onfocus={(e) => scrollFieldIntoSafeView(e.currentTarget)}
						placeholder={i18n.t('pin.placeholder')}
						aria-invalid={Boolean(errorMsg)}
						class="xm-input text-center text-xl tracking-[0.4em] tabular-nums"
					/>
					<Button large rounded type="submit" disabled={checking || pin.length !== PIN_LENGTH}>
						{i18n.t('pin.unlock')}
					</Button>
				</form>
			{:else}
				<form class="space-y-3" novalidate onsubmit={unlockWithPassword}>
					<label for="pw-lock-input" class="sr-only">{i18n.t('pin.passwordPlaceholder')}</label>
					<input
						id="pw-lock-input"
						type="password"
						enterkeyhint="done"
						autocomplete="current-password"
						value={password}
						oninput={handlePasswordInput}
						onfocus={(e) => scrollFieldIntoSafeView(e.currentTarget)}
						placeholder={i18n.t('pin.passwordPlaceholder')}
						aria-invalid={Boolean(errorMsg)}
						class="xm-input"
					/>
					<Button large rounded type="submit" disabled={checking || !password}>
						{i18n.t('pin.unlock')}
					</Button>
				</form>
			{/if}

			{#if canTryBiometric}
				<Button outline large rounded onclick={unlockWithBiometric}>
					<Fingerprint class="mr-2 h-5 w-5" aria-hidden="true" /> {i18n.t('pin.useBiometric')}
				</Button>
			{/if}

			{#if hasPin}
				<button
					type="button"
					class="text-xs font-medium xm-text-secondary underline-offset-2 transition-colors hover:xm-text-primary hover:underline"
					onclick={toggleMode}
				>
					{mode === 'pin' ? i18n.t('pin.usePassword') : i18n.t('pin.usePin')}
				</button>
			{/if}
		</div>
	</div>
{/if}
