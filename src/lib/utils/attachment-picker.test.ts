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
import {
	resolveNativePickError,
	resolveNativePickResult
} from './attachment-picker';

describe('resolveNativePickResult', () => {
	it('returns cancelled in Tauri when native picker is cancelled (never falls back)', () => {
		expect(resolveNativePickResult({ cancelled: true, size: 0 }, true)).toEqual({
			kind: 'cancelled'
		});
	});

	it('returns cancelled in browser when picker is cancelled', () => {
		expect(resolveNativePickResult({ cancelled: true }, false)).toEqual({
			kind: 'cancelled'
		});
	});

	it('returns import with provided metadata for a valid picked file', () => {
		expect(
			resolveNativePickResult(
				{
					cancelled: false,
					localPath: '/tmp/photo.png',
					filename: 'photo.png',
					mimeType: 'image/png',
					size: 2048
				},
				true
			)
		).toEqual({
			kind: 'import',
			localPath: '/tmp/photo.png',
			filename: 'photo.png',
			mimeType: 'image/png',
			size: 2048
		});
	});

	it('defaults mimeType and size when omitted for a valid picked file', () => {
		expect(
			resolveNativePickResult(
				{
					cancelled: false,
					localPath: '/tmp/blob.bin',
					filename: 'blob.bin',
					mimeType: null
				},
				false
			)
		).toEqual({
			kind: 'import',
			localPath: '/tmp/blob.bin',
			filename: 'blob.bin',
			mimeType: 'application/octet-stream',
			size: 0
		});
	});

	it('returns cancelled in Tauri on incomplete non-cancel payload (never double-opens)', () => {
		expect(
			resolveNativePickResult(
				{ cancelled: false, localPath: '/tmp/only-path', filename: null },
				true
			)
		).toEqual({ kind: 'cancelled' });

		expect(
			resolveNativePickResult(
				{ cancelled: false, localPath: null, filename: 'only-name.txt' },
				true
			)
		).toEqual({ kind: 'cancelled' });
	});

	it('returns fallback_html_input in browser on incomplete non-cancel payload', () => {
		expect(
			resolveNativePickResult(
				{ cancelled: false, localPath: null, filename: null },
				false
			)
		).toEqual({ kind: 'fallback_html_input' });
	});
});

describe('resolveNativePickError', () => {
	it('returns error in Tauri on Error instance (never double-opens)', () => {
		expect(resolveNativePickError(new Error('Permission denied'), true)).toEqual({
			kind: 'error',
			message: 'Permission denied'
		});
	});

	it('returns error with fallback message in Tauri on empty/falsy error', () => {
		expect(resolveNativePickError('', true)).toEqual({
			kind: 'error',
			message: 'Failed to pick file'
		});

		expect(resolveNativePickError(null, true)).toEqual({
			kind: 'error',
			message: 'Failed to pick file'
		});
	});

	it('returns stringified error message in Tauri for non-Error values', () => {
		expect(resolveNativePickError('picker crashed', true)).toEqual({
			kind: 'error',
			message: 'picker crashed'
		});
	});

	it('returns fallback_html_input in browser on error', () => {
		expect(resolveNativePickError(new Error('Plugin unavailable'), false)).toEqual({
			kind: 'fallback_html_input'
		});
	});
});
