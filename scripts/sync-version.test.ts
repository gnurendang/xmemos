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
	computeVersionCode,
	findStaleDocVersions,
	syncReadmeVersionBadge
} from './sync-version';

describe('computeVersionCode', () => {
	it('computes deterministic Android versionCode from SemVer', () => {
		expect(computeVersionCode('1.0.14')).toBe(1000014);
		expect(computeVersionCode('2.3.4')).toBe(2003004);
		expect(computeVersionCode('1.0.14-beta.1')).toBe(1000014);
	});

	it('throws on invalid SemVer or out-of-range components', () => {
		expect(() => computeVersionCode('invalid')).toThrow(/Invalid SemVer/);
		expect(() => computeVersionCode('1.1000.0')).toThrow(/< 1000/);
		expect(() => computeVersionCode('1.0.1000')).toThrow(/< 1000/);
	});
});

describe('syncReadmeVersionBadge', () => {
	it('returns unchanged when badge already matches target version', () => {
		const content =
			'[![Version](https://img.shields.io/badge/Version-1.0.14-2563EB)](CHANGELOG.md)';
		const result = syncReadmeVersionBadge(content, '1.0.14');
		expect(result.matched).toBe(true);
		expect(result.currentVersion).toBe('1.0.14');
		expect(result.updated).toBe(content);
	});

	it('updates badge when current version differs from target version', () => {
		const content =
			'Header\n[![Version](https://img.shields.io/badge/Version-1.0.13-2563eb)](CHANGELOG.md)\nFooter';
		const result = syncReadmeVersionBadge(content, '1.0.14');
		expect(result.matched).toBe(true);
		expect(result.currentVersion).toBe('1.0.13');
		expect(result.updated).toBe(
			'Header\n[![Version](https://img.shields.io/badge/Version-1.0.14-2563eb)](CHANGELOG.md)\nFooter'
		);
	});

	it('reports matched=false when badge is missing', () => {
		const content = '# Xmemos\nNo version badge here.\n';
		const result = syncReadmeVersionBadge(content, '1.0.14');
		expect(result.matched).toBe(false);
		expect(result.currentVersion).toBeNull();
		expect(result.updated).toBe(content);
	});

	it('supports prerelease SemVer tags in badge', () => {
		const content =
			'[![Version](https://img.shields.io/badge/Version-1.0.14-beta.1-0ea5e9)](CHANGELOG.md)';
		const result = syncReadmeVersionBadge(content, '1.0.14');
		expect(result.matched).toBe(true);
		expect(result.currentVersion).toBe('1.0.14-beta.1');
		expect(result.updated).toBe(
			'[![Version](https://img.shields.io/badge/Version-1.0.14-0ea5e9)](CHANGELOG.md)'
		);
	});
});

describe('findStaleDocVersions', () => {
	it('detects all 6 narrow Xmemos-release-context patterns with line numbers', () => {
		const sample = [
			'Download Xmemos-v1.0.11.AppImage',
			'URL https://github.com/gnurendang/xmemos/releases/download/v1.0.11/app.zip',
			'Tag https://github.com/gnurendang/xmemos/releases/tag/v1.0.12',
			'package version="1.0.10"',
			'versionName: 1.0.11',
			'CurrentVersion: 1.0.12',
			'commit: v1.0.11',
			'- **Latest release:** `v1.0.11`'
		].join('\n');

		const hits = findStaleDocVersions('docs/guide.md', sample);
		expect(hits).toEqual([
			{ file: 'docs/guide.md', line: 1, match: 'Xmemos-v1.0.11' },
			{ file: 'docs/guide.md', line: 2, match: 'releases/download/v1.0.11' },
			{ file: 'docs/guide.md', line: 3, match: 'releases/tag/v1.0.12' },
			{ file: 'docs/guide.md', line: 4, match: 'version="1.0.10"' },
			{ file: 'docs/guide.md', line: 5, match: 'versionName: 1.0.11' },
			{ file: 'docs/guide.md', line: 6, match: 'CurrentVersion: 1.0.12' },
			{ file: 'docs/guide.md', line: 7, match: 'commit: v1.0.11' },
			{ file: 'docs/guide.md', line: 8, match: 'Latest release:** `v1.0.11' }
		]);
	});

	it('produces zero false positives on third-party versions and plain prose', () => {
		const clean = [
			'- serde_json 1.0.157',
			'- Memos 0.24.0',
			'- Node 22.17.0',
			'- Rust 1.100.0',
			'- glibc 2.35',
			'- GNOME 51',
			'- WCAG 2.2',
			'Fitur ini tersedia mulai rilis v1.0.11 dan seterusnya.',
			'Use placeholder Xmemos-v<VERSION> and version="<VERSION>"'
		].join('\n');

		expect(findStaleDocVersions('docs/stack.md', clean)).toEqual([]);
	});
});
