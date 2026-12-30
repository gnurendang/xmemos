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

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export type EditorWindowMode = 'write' | 'split' | 'preview';

export interface EditorWindowBounds {
	x: number;
	y: number;
	width: number;
	height: number;
	maximized: boolean;
}

export const DEFAULT_EDITOR_MIN_WIDTH = 560;
export const DEFAULT_EDITOR_MIN_HEIGHT = 420;
export const EDITOR_VIEWPORT_MARGIN = 16;
export const EDITOR_WINDOW_STORAGE_KEY = 'xmemos.editorWindow.v1';

export function getDefaultEditorBounds(
	viewportWidth: number,
	viewportHeight: number,
	mode: EditorWindowMode
): EditorWindowBounds {
	const vw = Math.max(0, Math.round(viewportWidth));
	const vh = Math.max(0, Math.round(viewportHeight));
	const maxWidth = Math.max(0, vw - EDITOR_VIEWPORT_MARGIN * 2);
	const maxHeight = Math.max(0, vh - EDITOR_VIEWPORT_MARGIN * 2);

	const targetWidth =
		mode === 'split'
			? Math.min(Math.round(vw * 0.94), 1280)
			: Math.min(Math.round(vw * 0.9), 960);
	const targetHeight =
		mode === 'split'
			? Math.min(Math.round(vh * 0.86), 840)
			: Math.min(Math.round(vh * 0.84), 780);

	const minWidth = Math.min(DEFAULT_EDITOR_MIN_WIDTH, maxWidth);
	const minHeight = Math.min(DEFAULT_EDITOR_MIN_HEIGHT, maxHeight);
	const width = Math.max(minWidth, Math.min(maxWidth, targetWidth));
	const height = Math.max(minHeight, Math.min(maxHeight, targetHeight));
	const x = Math.max(EDITOR_VIEWPORT_MARGIN, Math.round((vw - width) / 2));
	const y = Math.max(EDITOR_VIEWPORT_MARGIN, Math.round((vh - height) / 2));

	return { x, y, width, height, maximized: false };
}

export function clampEditorBounds(
	bounds: EditorWindowBounds,
	viewportWidth: number,
	viewportHeight: number
): EditorWindowBounds {
	const vw = Math.max(0, Math.round(viewportWidth));
	const vh = Math.max(0, Math.round(viewportHeight));
	const maxWidth = Math.max(0, vw - EDITOR_VIEWPORT_MARGIN * 2);
	const maxHeight = Math.max(0, vh - EDITOR_VIEWPORT_MARGIN * 2);
	const minWidth = Math.min(DEFAULT_EDITOR_MIN_WIDTH, maxWidth);
	const minHeight = Math.min(DEFAULT_EDITOR_MIN_HEIGHT, maxHeight);

	const safeW = Number.isFinite(bounds.width) ? Math.round(bounds.width) : minWidth;
	const safeH = Number.isFinite(bounds.height) ? Math.round(bounds.height) : minHeight;
	const width = Math.max(minWidth, Math.min(maxWidth, safeW));
	const height = Math.max(minHeight, Math.min(maxHeight, safeH));

	const maxX = Math.max(EDITOR_VIEWPORT_MARGIN, vw - width - EDITOR_VIEWPORT_MARGIN);
	const maxY = Math.max(EDITOR_VIEWPORT_MARGIN, vh - height - EDITOR_VIEWPORT_MARGIN);
	const safeX = Number.isFinite(bounds.x) ? Math.round(bounds.x) : EDITOR_VIEWPORT_MARGIN;
	const safeY = Number.isFinite(bounds.y) ? Math.round(bounds.y) : EDITOR_VIEWPORT_MARGIN;
	const x = Math.max(EDITOR_VIEWPORT_MARGIN, Math.min(maxX, safeX));
	const y = Math.max(EDITOR_VIEWPORT_MARGIN, Math.min(maxY, safeY));

	return { x, y, width, height, maximized: Boolean(bounds.maximized) };
}

export function computeResizedBounds(
	start: EditorWindowBounds,
	dir: ResizeDirection,
	dx: number,
	dy: number,
	viewportWidth: number,
	viewportHeight: number
): EditorWindowBounds {
	const m = EDITOR_VIEWPORT_MARGIN;
	const vw = Math.max(0, Math.round(viewportWidth));
	const vh = Math.max(0, Math.round(viewportHeight));
	const maxW = Math.max(0, vw - m * 2);
	const maxH = Math.max(0, vh - m * 2);
	const minW = Math.min(DEFAULT_EDITOR_MIN_WIDTH, maxW);
	const minH = Math.min(DEFAULT_EDITOR_MIN_HEIGHT, maxH);

	const safeDx = Number.isFinite(dx) ? dx : 0;
	const safeDy = Number.isFinite(dy) ? dy : 0;

	let x = Math.round(start.x);
	let y = Math.round(start.y);
	let width = Math.round(start.width);
	let height = Math.round(start.height);

	const pinnedRight = x + width;
	const pinnedBottom = y + height;

	if (dir.includes('e')) {
		const maxRightW = Math.max(minW, vw - m - x);
		width = Math.max(minW, Math.min(maxRightW, Math.round(start.width + safeDx)));
	} else if (dir.includes('w')) {
		const maxLeftW = Math.max(minW, pinnedRight - m);
		width = Math.max(minW, Math.min(maxLeftW, Math.round(start.width - safeDx)));
		x = pinnedRight - width;
	}

	if (dir.includes('s')) {
		const maxBottomH = Math.max(minH, vh - m - y);
		height = Math.max(minH, Math.min(maxBottomH, Math.round(start.height + safeDy)));
	} else if (dir.includes('n')) {
		const maxTopH = Math.max(minH, pinnedBottom - m);
		height = Math.max(minH, Math.min(maxTopH, Math.round(start.height - safeDy)));
		y = pinnedBottom - height;
	}

	return { x, y, width, height, maximized: false };
}

export function loadEditorWindowPrefs(): EditorWindowBounds | null {
	if (typeof localStorage === 'undefined') {
		return null;
	}
	try {
		const raw = localStorage.getItem(EDITOR_WINDOW_STORAGE_KEY);
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return null;
		const candidate = parsed as Partial<Record<keyof EditorWindowBounds, unknown>>;
		if (
			typeof candidate.x !== 'number' ||
			typeof candidate.y !== 'number' ||
			typeof candidate.width !== 'number' ||
			typeof candidate.height !== 'number' ||
			!Number.isFinite(candidate.x) ||
			!Number.isFinite(candidate.y) ||
			!Number.isFinite(candidate.width) ||
			!Number.isFinite(candidate.height) ||
			candidate.width <= 0 ||
			candidate.height <= 0
		) {
			return null;
		}
		return {
			x: Math.round(candidate.x),
			y: Math.round(candidate.y),
			width: Math.round(candidate.width),
			height: Math.round(candidate.height),
			maximized: candidate.maximized === true
		};
	} catch {
		return null;
	}
}

export function saveEditorWindowPrefs(prefs: EditorWindowBounds): void {
	if (typeof localStorage === 'undefined') {
		return;
	}
	try {
		localStorage.setItem(EDITOR_WINDOW_STORAGE_KEY, JSON.stringify(prefs));
	} catch {
		// Ignore storage quota or private-mode failures.
	}
}
