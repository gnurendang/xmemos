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
	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import {
		highlightHtmlMatches,
		onKatexReady,
		onPrismReady,
		renderMemoMarkdown
	} from '#lib/utils/markdown.ts';

	interface Props {
		content: string;
		canToggleTask?: boolean;
		highlightTerms?: string[];
		onToggleTask?: (taskIndex: number) => void | Promise<void>;
		onSelectTag?: (tag: string) => void;
	}

	let {
		content,
		canToggleTask = false,
		highlightTerms = [],
		onToggleTask,
		onSelectTag
	}: Props = $props();

	let katexTick = $state(0);
	let prismTick = $state(0);
	const togglingIndices = new Set<number>();

	function triggerTaskToggle(idx: number): void {
		if (!canToggleTask || !onToggleTask || Number.isNaN(idx) || togglingIndices.has(idx)) return;
		togglingIndices.add(idx);
		void Promise.resolve(onToggleTask(idx))
			.catch((err) => {
				toastState.show(err instanceof Error ? err.message : String(err), 'error');
			})
			.finally(() => {
				togglingIndices.delete(idx);
			});
	}
	$effect(() => {
		if (!content.includes('$')) return;
		return onKatexReady(() => {
			katexTick += 1;
		});
	});

	$effect(() => {
		if (!content.includes('```')) return;
		return onPrismReady(() => {
			prismTick += 1;
		});
	});

	let renderedHtml = $derived.by(() => {
		void katexTick;
		void prismTick;
		const base = renderMemoMarkdown(content);
		return highlightTerms.length > 0 ? highlightHtmlMatches(base, highlightTerms) : base;
	});

	function handleClick(event: MouseEvent): void {
		const target = event.target as HTMLElement | null;
		if (!target) return;

		const copyBtn = target.closest<HTMLButtonElement>('[data-copy-code]');
		if (copyBtn) {
			event.preventDefault();
			event.stopPropagation();
			const codeEl = copyBtn.closest('.xm-code-block')?.querySelector('pre code');
			const rawCode = codeEl?.textContent ?? '';
			if (rawCode) {
				void navigator.clipboard.writeText(rawCode).then(() => {
					toastState.show(i18n.t('memo.copiedCode'), 'success');
				});
			}
			return;
		}

		const checkbox = target.closest<HTMLInputElement>('input.xm-task-checkbox[data-task-index]');
		if (checkbox && checkbox.dataset.taskIndex !== undefined) {
			event.preventDefault();
			event.stopPropagation();
			triggerTaskToggle(Number(checkbox.dataset.taskIndex));
			return;
		}

		const tagBtn = target.closest<HTMLElement>('[data-tag]');
		if (tagBtn?.dataset.tag && onSelectTag) {
			event.preventDefault();
			event.stopPropagation();
			onSelectTag(tagBtn.dataset.tag);
		}
	}
	function handleKeydown(event: KeyboardEvent): void {
		if (event.key !== ' ' && event.key !== 'Enter') return;
		const target = event.target as HTMLElement | null;
		const checkbox = target?.closest<HTMLInputElement>('input.xm-task-checkbox[data-task-index]');
		if (checkbox && checkbox.dataset.taskIndex !== undefined) {
			event.preventDefault();
			event.stopPropagation();
			triggerTaskToggle(Number(checkbox.dataset.taskIndex));
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="memo-prose {!canToggleTask ? 'xm-prose-readonly' : ''}"
	onclick={handleClick}
	onkeydown={handleKeydown}
>
	{@html renderedHtml}
</div>
