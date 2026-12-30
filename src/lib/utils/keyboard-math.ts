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

export const KEYBOARD_THRESHOLD_PX = 100;

export interface KeyboardViewportInput {
	innerHeight: number;
	closedInnerHeight: number;
	vvHeight: number;
	vvOffsetTop: number;
	nativeImeVisible: boolean;
	nativeImeHeightDp: number;
	thresholdPx?: number;
}

export interface KeyboardViewportMetrics {
	open: boolean;
	inset: number;
	viewportHeight: number;
	viewportOffsetTop: number;
}

/**
 * Computes effective soft-keyboard inset and visible viewport height without
 * double-shrinking across Android edge-to-edge WebView, WebView M139+ visualViewport
 * resizing, adjustResize layout resizing, iOS Safari, and desktop browsers.
 */
export function computeKeyboardViewportMetrics(
	input: KeyboardViewportInput
): KeyboardViewportMetrics {
	const thresholdPx = input.thresholdPx ?? KEYBOARD_THRESHOLD_PX;
	const vvInset = Math.max(0, Math.round(input.innerHeight - input.vvHeight - input.vvOffsetTop));
	const nativeResizeDelta = Math.max(0, Math.round(input.closedInnerHeight - input.innerHeight));
	const effectiveNativeImeInset = input.nativeImeVisible
		? Math.max(0, Math.round(input.nativeImeHeightDp) - nativeResizeDelta)
		: 0;
	const inset = Math.max(vvInset, effectiveNativeImeInset);
	const open = input.nativeImeVisible || inset >= thresholdPx;
	const effectiveLayoutHeight = Math.max(200, Math.round(input.innerHeight - effectiveNativeImeInset));
	const viewportHeight = Math.max(200, Math.min(Math.round(input.vvHeight), effectiveLayoutHeight));
	const viewportOffsetTop = Math.max(0, Math.round(input.vvOffsetTop));

	return {
		open,
		inset,
		viewportHeight,
		viewportOffsetTop
	};
}
