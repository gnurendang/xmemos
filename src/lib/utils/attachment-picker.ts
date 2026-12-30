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

export interface NativePickDocumentResult {
	cancelled: boolean;
	localPath?: string | null;
	filename?: string | null;
	mimeType?: string | null;
	size?: number;
}

export type AttachmentPickOutcome =
	| { kind: 'import'; localPath: string; filename: string; mimeType: string; size: number }
	| { kind: 'cancelled' }
	| { kind: 'fallback_html_input' }
	| { kind: 'error'; message: string };

export function resolveNativePickResult(
	picked: NativePickDocumentResult,
	inTauri: boolean
): AttachmentPickOutcome {
	if (picked.cancelled) {
		return { kind: 'cancelled' };
	}

	if (picked.localPath && picked.filename) {
		return {
			kind: 'import',
			localPath: picked.localPath,
			filename: picked.filename,
			mimeType: picked.mimeType || 'application/octet-stream',
			size: picked.size ?? 0
		};
	}

	return inTauri ? { kind: 'cancelled' } : { kind: 'fallback_html_input' };
}

export function resolveNativePickError(
	err: unknown,
	inTauri: boolean
): AttachmentPickOutcome {
	if (!inTauri) {
		return { kind: 'fallback_html_input' };
	}

	const message =
		err instanceof Error
			? err.message
			: String(err || 'Failed to pick file');
	return { kind: 'error', message };
}
