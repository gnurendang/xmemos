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

<script module lang="ts">
	export interface IosSelectOption<V extends string = string> {
		value: V;
		label: string;
		disabled?: boolean;
	}
</script>

<script lang="ts" generics="T extends string = string">
	import { tick } from 'svelte';
	import { Check, ChevronsUpDown } from 'lucide-svelte';

	import { backStack } from '#lib/state/back-stack.svelte.ts';

	interface Props {
		id?: string;
		ariaLabel?: string;
		ariaLabelledby?: string;
		value: T;
		options: ReadonlyArray<IosSelectOption<T>>;
		onchange: (value: T) => void;
		disabled?: boolean;
		align?: 'start' | 'end';
		triggerClass?: string;
	}

	let {
		id,
		ariaLabel,
		ariaLabelledby,
		value,
		options,
		onchange,
		disabled = false,
		align = 'end',
		triggerClass = ''
	}: Props = $props();

	const instanceId = $props.id();
	let listboxId = $derived(id ? `${id}-listbox` : `xm-ios-select-${instanceId}`);

	let opened = $state(false);
	let focusedIndex = $state(-1);
	let menuStyle = $state('');
	let triggerEl = $state<HTMLButtonElement | null>(null);
	let listboxEl = $state<HTMLDivElement | null>(null);
	let optionEls: (HTMLButtonElement | null)[] = [];

	let selectedOption = $derived(options.find((opt) => opt.value === value) ?? null);

	function computeMenuStyle(): string {
		if (!triggerEl || typeof window === 'undefined') return '';
		const rect = triggerEl.getBoundingClientRect();
		const margin = 12;
		const maxMenuHeight = 260;
		const isDesktop = window.innerWidth >= 768;
		const rowHeight = isDesktop ? 36 : 44;
		const estimatedHeight = Math.min(maxMenuHeight, options.length * rowHeight + 12);
		const width = Math.min(window.innerWidth - margin * 2, Math.max(rect.width, 168));

		let left = align === 'end' ? rect.right - width : rect.left;
		if (left < margin) left = margin;
		if (left + width > window.innerWidth - margin) {
			left = Math.max(margin, window.innerWidth - width - margin);
		}

		const spaceBelow = window.innerHeight - rect.bottom - margin;
		const spaceAbove = rect.top - margin;
		const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

		if (openAbove) {
			const maxHeight = Math.max(96, Math.min(maxMenuHeight, spaceAbove - 6));
			const bottom = Math.max(margin, window.innerHeight - rect.top + 6);
			return `left:${Math.round(left)}px;bottom:${Math.round(bottom)}px;width:${Math.round(width)}px;max-height:${Math.round(maxHeight)}px;`;
		}

		const maxHeight = Math.max(96, Math.min(maxMenuHeight, spaceBelow - 6));
		const top = Math.max(margin, rect.bottom + 6);
		return `left:${Math.round(left)}px;top:${Math.round(top)}px;width:${Math.round(width)}px;max-height:${Math.round(maxHeight)}px;`;
	}

	function findFirstEnabledIndex(): number {
		return options.findIndex((opt) => !opt.disabled);
	}

	function findLastEnabledIndex(): number {
		for (let i = options.length - 1; i >= 0; i--) {
			if (!options[i]?.disabled) return i;
		}
		return -1;
	}

	function findNextEnabledIndex(start: number, step: 1 | -1): number {
		if (options.length === 0) return -1;
		for (let i = 1; i <= options.length; i++) {
			const idx = (start + step * i + options.length) % options.length;
			if (!options[idx]?.disabled) return idx;
		}
		return -1;
	}

	async function openMenu(): Promise<void> {
		if (disabled || options.length === 0) return;
		menuStyle = computeMenuStyle();
		opened = true;
		const selectedIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
		focusedIndex = selectedIdx !== -1 ? selectedIdx : findFirstEnabledIndex();
		await tick();
		if (focusedIndex >= 0 && optionEls[focusedIndex]) {
			optionEls[focusedIndex]?.focus();
		} else {
			listboxEl?.focus();
		}
	}

	function closeMenu(restoreFocus = false): void {
		if (!opened) return;
		opened = false;
		focusedIndex = -1;
		if (restoreFocus) {
			void tick().then(() => {
				triggerEl?.focus();
			});
		}
	}

	function selectOption(opt: IosSelectOption<T>): void {
		if (opt.disabled) return;
		if (opt.value !== value) {
			onchange(opt.value);
		}
		closeMenu(true);
	}

	function handleTriggerClick(event: MouseEvent): void {
		event.stopPropagation();
		if (opened) {
			closeMenu(false);
		} else {
			void openMenu();
		}
	}

	function handleTriggerKeydown(event: KeyboardEvent): void {
		if (disabled) return;
		if (
			event.key === 'Enter' ||
			event.key === ' ' ||
			event.key === 'ArrowDown' ||
			event.key === 'ArrowUp'
		) {
			event.preventDefault();
			event.stopPropagation();
			void openMenu();
		}
	}

	function focusOption(index: number): void {
		if (index < 0 || index >= options.length) return;
		focusedIndex = index;
		optionEls[index]?.focus();
	}

	function handleListboxKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeMenu(true);
			return;
		}
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			const base = focusedIndex >= 0 ? focusedIndex : -1;
			focusOption(findNextEnabledIndex(base, 1));
			return;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			const base = focusedIndex >= 0 ? focusedIndex : 0;
			focusOption(findNextEnabledIndex(base, -1));
			return;
		}
		if (event.key === 'Home') {
			event.preventDefault();
			focusOption(findFirstEnabledIndex());
			return;
		}
		if (event.key === 'End') {
			event.preventDefault();
			focusOption(findLastEnabledIndex());
			return;
		}
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			event.stopPropagation();
			const active = options[focusedIndex];
			if (active && !active.disabled) {
				selectOption(active);
			}
			return;
		}
		if (event.key === 'Tab') {
			closeMenu(false);
		}
	}

	function handleWindowKeydown(event: KeyboardEvent): void {
		if (opened && event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeMenu(true);
		}
	}

	$effect(() => {
		if (!opened) return;
		return backStack.register({
			id: `ios-select-${listboxId}`,
			priority: 90,
			handle: () => {
				closeMenu(true);
				return true;
			}
		});
	});
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onresize={() => {
		if (opened) closeMenu(false);
	}}
/>

<button
	bind:this={triggerEl}
	type="button"
	{id}
	{disabled}
	aria-haspopup="listbox"
	aria-expanded={opened}
	aria-controls={listboxId}
	aria-label={ariaLabel}
	aria-labelledby={ariaLabelledby}
	class="xm-input inline-flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--xm-accent)] disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[34px] {triggerClass}"
	onclick={handleTriggerClick}
	onkeydown={handleTriggerKeydown}
>
	<span class="min-w-0 truncate">{selectedOption?.label ?? value}</span>
	<ChevronsUpDown class="h-3.5 w-3.5 shrink-0 xm-text-muted" aria-hidden="true" />
</button>

{#if opened}
	<div
		class="fixed inset-0 z-[89]"
		aria-hidden="true"
		onclick={(e) => {
			e.stopPropagation();
			closeMenu(false);
		}}
	></div>

	<div
		bind:this={listboxEl}
		id={listboxId}
		role="listbox"
		tabindex="-1"
		aria-label={ariaLabel}
		aria-labelledby={ariaLabelledby}
		style={menuStyle}
		class="glass-elevated fixed z-[90] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--xm-glass-border)] p-1.5 shadow-xl"
		onkeydown={handleListboxKeydown}
	>
		{#each options as opt, index (opt.value)}
			{@const isSelected = opt.value === value}
			<button
				bind:this={optionEls[index]}
				type="button"
				role="option"
				aria-selected={isSelected}
				aria-disabled={opt.disabled || undefined}
				disabled={opt.disabled}
				tabindex={focusedIndex === index ? 0 : -1}
				class="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--xm-accent)] disabled:cursor-not-allowed disabled:opacity-45 md:min-h-[34px] {isSelected
					? 'bg-[var(--xm-accent-btn)] text-white'
					: focusedIndex === index
						? 'bg-[var(--xm-surface-subtle)] xm-text-primary'
						: 'xm-text-primary hover:bg-[var(--xm-surface-subtle)]'}"
				onmouseenter={() => {
					if (!opt.disabled) focusedIndex = index;
				}}
				onclick={(e) => {
					e.stopPropagation();
					selectOption(opt);
				}}
			>
				<span class="min-w-0 truncate">{opt.label}</span>
				{#if isSelected}
					<Check class="h-3.5 w-3.5 shrink-0 text-white" aria-hidden="true" />
				{/if}
			</button>
		{/each}
	</div>
{/if}
