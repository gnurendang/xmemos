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

import { KEYBOARD_THRESHOLD_PX, computeKeyboardViewportMetrics } from './keyboard-math';

interface AndroidImeSnapshot {
	height: number;
	visible: boolean;
}

type UpdateAndroidInsetsFn = (
	top: number,
	bottom: number,
	left: number,
	right: number,
	imeHeightDp?: number,
	imeVisible?: boolean
) => void;

declare global {
	interface Window {
		__xmLastAndroidIme?: AndroidImeSnapshot;
		__xmUpdateAndroidInsets?: UpdateAndroidInsetsFn;
	}
}

/**
 * Tracks mobile soft-keyboard geometry via the standard Visual Viewport API
 * merged with native Android IME insets bridged onto `window`.
 * Syncs `--xm-vvh`, `--xm-vvt`, and `--xm-kb-inset` CSS custom properties so
 * sheets, dialogs, and input modals stay stably positioned above the Android
 * / iOS on-screen keyboard without jumping, clipping, or double-shrinking.
 */
class KeyboardViewportState {
	open = $state(false);
	inset = $state(0);
	viewportHeight = $state(0);
}

export const keyboardState = new KeyboardViewportState();

export function initKeyboardViewportSync(): () => void {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return () => {};
	}

	const root = document.documentElement;
	let rafId = 0;
	let closedInnerHeight = window.innerHeight;
	let lastInnerWidth = window.innerWidth;

	const preHydrationIme = window.__xmLastAndroidIme;
	let nativeImeHeightDp =
		preHydrationIme && Number.isFinite(preHydrationIme.height)
			? Math.max(0, preHydrationIme.height)
			: 0;
	let nativeImeVisible = Boolean(preHydrationIme?.visible);

	const sync = (): void => {
		rafId = 0;
		const innerHeight = window.innerHeight;
		const innerWidth = window.innerWidth;
		const vv = window.visualViewport;
		const vvHeight = vv ? vv.height : innerHeight;
		const vvOffsetTop = vv ? vv.offsetTop : 0;
		const vvInset = Math.max(0, Math.round(innerHeight - vvHeight - vvOffsetTop));

		if (innerWidth !== lastInnerWidth) {
			lastInnerWidth = innerWidth;
			closedInnerHeight = innerHeight;
		} else if (!nativeImeVisible && vvInset < KEYBOARD_THRESHOLD_PX) {
			closedInnerHeight = innerHeight;
		}

		const metrics = computeKeyboardViewportMetrics({
			innerHeight,
			closedInnerHeight,
			vvHeight,
			vvOffsetTop,
			nativeImeVisible,
			nativeImeHeightDp
		});

		keyboardState.viewportHeight = metrics.viewportHeight;
		keyboardState.inset = metrics.inset;
		keyboardState.open = metrics.open;

		root.style.setProperty('--xm-vvh', `${metrics.viewportHeight}px`);
		root.style.setProperty('--xm-vvt', `${metrics.viewportOffsetTop}px`);
		root.style.setProperty('--xm-kb-inset', `${metrics.inset}px`);
		root.classList.toggle('xm-kb-open', metrics.open);
	};

	const scheduleSync = (): void => {
		if (rafId !== 0) return;
		rafId = window.requestAnimationFrame(sync);
	};

	const handleAndroidInsets: UpdateAndroidInsetsFn = (
		_top,
		_bottom,
		_left,
		_right,
		imeHeightDp,
		imeVisible
	) => {
		if (typeof imeHeightDp === 'number' && Number.isFinite(imeHeightDp)) {
			nativeImeHeightDp = Math.max(0, imeHeightDp);
		}
		if (typeof imeVisible === 'boolean') {
			nativeImeVisible = imeVisible;
		}
		scheduleSync();
	};

	window.__xmUpdateAndroidInsets = handleAndroidInsets;

	sync();

	const vv = window.visualViewport;
	vv?.addEventListener('resize', scheduleSync, { passive: true });
	vv?.addEventListener('scroll', scheduleSync, { passive: true });
	window.addEventListener('resize', scheduleSync, { passive: true });
	window.addEventListener('orientationchange', scheduleSync, { passive: true });

	return () => {
		if (rafId !== 0) {
			window.cancelAnimationFrame(rafId);
		}
		vv?.removeEventListener('resize', scheduleSync);
		vv?.removeEventListener('scroll', scheduleSync);
		window.removeEventListener('resize', scheduleSync);
		window.removeEventListener('orientationchange', scheduleSync);
		if (window.__xmUpdateAndroidInsets === handleAndroidInsets) {
			delete window.__xmUpdateAndroidInsets;
		}
	};
}

export function scrollFieldIntoSafeView(el: HTMLElement | null): void {
	if (!el || typeof window === 'undefined') return;
	window.setTimeout(() => {
		try {
			el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
		} catch {
			// Ignore scrollIntoView errors on detached nodes
		}
	}, 120);
}
