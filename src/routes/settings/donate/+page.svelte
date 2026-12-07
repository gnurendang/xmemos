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
	import { invoke, isTauri } from '@tauri-apps/api/core';
	import { Button } from 'konsta/svelte';
	import { Check, Copy, ExternalLink, Heart, QrCode, ShieldCheck, Wallet } from 'lucide-svelte';

	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import AppShell from '#lib/components/layout/AppShell.svelte';

	const TRAKTEER_URL = 'https://trakteer.id/gnurendang';
	const PAYMENT_METHODS = [
		'QRIS',
		'GoPay',
		'OVO',
		'DANA',
		'ShopeePay',
		'LinkAja',
		'Transfer Bank',
		'Koin Trakteer',
		'VISA / Mastercard'
	] as const;

	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	async function openTrakteer(): Promise<void> {
		if (isTauri()) {
			try {
				await invoke('plugin:opener|open_url', { url: TRAKTEER_URL });
				return;
			} catch {
				// Fallback to browser open
			}
		}
		window.open(TRAKTEER_URL, '_blank', 'noopener,noreferrer');
	}

	async function copyLink(): Promise<void> {
		try {
			await navigator.clipboard.writeText(TRAKTEER_URL);
			copied = true;
			toastState.show(i18n.t('donate.copied'), 'success');
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
				copyTimer = null;
			}, 2000);
		} catch {
			toastState.show(TRAKTEER_URL, 'info');
		}
	}
</script>

<AppShell
	title={i18n.t('donate.title')}
	backHref="/settings"
	backLabel={i18n.t('nav.settings')}
	showFab={false}
>
	<div class="mx-auto max-w-xl space-y-4">
		<!-- Hero Support Card -->
		<section class="glass-surface rounded-3xl p-5 text-center space-y-3">
			<div
				class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--xm-accent-soft)] xm-text-accent"
			>
				<Heart class="h-6 w-6" aria-hidden="true" />
			</div>
			<div class="space-y-1">
				<h1 class="text-lg font-bold xm-text-primary">{i18n.t('donate.heroTitle')}</h1>
				<p class="mx-auto max-w-md text-xs leading-relaxed xm-text-secondary">
					{i18n.t('donate.heroDesc')}
				</p>
			</div>

			<!-- High-Contrast White Frame QR Code (Lossless WebP, guaranteed scannable in Light & Dark) -->
			<div class="flex flex-col items-center gap-2.5 pt-2">
				<div
					class="rounded-2xl border border-black/10 bg-white p-3.5 shadow-[0_6px_20px_rgba(0,0,0,0.12)]"
				>
					<img
						src="/trakteer-qr.webp"
						alt={i18n.t('donate.qrAlt')}
						width="220"
						height="220"
						loading="eager"
						decoding="async"
						class="h-[208px] w-[208px] sm:h-[220px] sm:w-[220px] rounded-lg object-contain"
					/>
				</div>
				<div class="inline-flex items-center gap-1.5 text-[11px] font-medium xm-text-muted">
					<QrCode class="h-3.5 w-3.5 xm-text-accent" aria-hidden="true" />
					<span>{i18n.t('donate.qrCaption')}</span>
				</div>
			</div>

			<!-- Link + Actions -->
			<div class="pt-2 space-y-2.5">
				<div
					class="flex items-center justify-between gap-2 rounded-2xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] px-3.5 py-2.5 text-left"
				>
					<span class="truncate font-mono text-xs font-medium xm-text-primary select-all">
						{TRAKTEER_URL}
					</span>
					<button
						type="button"
						onclick={copyLink}
						class="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold xm-text-accent hover:bg-[var(--xm-accent-soft)] transition-colors cursor-pointer"
						aria-label={i18n.t('donate.copyLink')}
					>
						{#if copied}
							<Check class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{i18n.t('donate.copiedShort')}</span>
						{:else}
							<Copy class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{i18n.t('donate.copyLink')}</span>
						{/if}
					</button>
				</div>

				<Button large rounded onclick={openTrakteer} class="w-full !font-semibold">
					<ExternalLink class="mr-2 h-4 w-4" aria-hidden="true" />
					<span>{i18n.t('donate.openTrakteer')}</span>
				</Button>
			</div>
		</section>

		<!-- Official Trakteer 2026 How-To Steps -->
		<section class="glass-surface rounded-2xl p-4 space-y-3" aria-labelledby="donate-steps-heading">
			<h2 id="donate-steps-heading" class="text-sm font-bold xm-text-primary">
				{i18n.t('donate.howToTitle')}
			</h2>
			<ol class="space-y-2 text-xs leading-relaxed xm-text-secondary">
				<li class="flex items-start gap-2.5">
					<span
						class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--xm-accent-soft)] text-[11px] font-bold xm-text-accent"
					>
						1
					</span>
					<span>{i18n.t('donate.step1')}</span>
				</li>
				<li class="flex items-start gap-2.5">
					<span
						class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--xm-accent-soft)] text-[11px] font-bold xm-text-accent"
					>
						2
					</span>
					<span>{i18n.t('donate.step2')}</span>
				</li>
				<li class="flex items-start gap-2.5">
					<span
						class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--xm-accent-soft)] text-[11px] font-bold xm-text-accent"
					>
						3
					</span>
					<span>{i18n.t('donate.step3')}</span>
				</li>
				<li class="flex items-start gap-2.5">
					<span
						class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--xm-accent-soft)] text-[11px] font-bold xm-text-accent"
					>
						4
					</span>
					<span>{i18n.t('donate.step4')}</span>
				</li>
			</ol>
		</section>

		<!-- Official Supported Payment Methods (Trakteer Help Center 2026) -->
		<section class="glass-surface rounded-2xl p-4 space-y-2.5" aria-labelledby="donate-methods-heading">
			<h2
				id="donate-methods-heading"
				class="flex items-center gap-1.5 text-sm font-bold xm-text-primary"
			>
				<Wallet class="h-4 w-4 xm-text-accent" aria-hidden="true" />
				<span>{i18n.t('donate.methodsTitle')}</span>
			</h2>
			<div class="flex flex-wrap gap-1.5">
				{#each PAYMENT_METHODS as method (method)}
					<span
						class="rounded-full border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] px-2.5 py-1 text-[11px] font-medium xm-text-secondary"
					>
						{method}
					</span>
				{/each}
			</div>
			<p class="flex items-start gap-1.5 pt-1 text-[11px] leading-relaxed xm-text-muted">
				<ShieldCheck class="mt-0.5 h-3.5 w-3.5 shrink-0 xm-text-success" aria-hidden="true" />
				<span>{i18n.t('donate.privacyNote')}</span>
			</p>
		</section>
	</div>
</AppShell>
