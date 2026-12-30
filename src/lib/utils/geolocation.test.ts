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
	buildGeoUri,
	buildOsmWebUrl,
	mapGeolocationErrorCode,
	mapNativeGeoErrorCode,
	normalizeCoords
} from './geolocation.ts';

describe('geolocation utilities', () => {
	describe('normalizeCoords', () => {
		it('rounds coordinates to 6 decimal places', () => {
			expect(normalizeCoords(-6.20881234, 106.8456789)).toEqual({
				latitude: -6.208812,
				longitude: 106.845679
			});
		});

		it('clamps out-of-range latitude and longitude', () => {
			expect(normalizeCoords(120, -250)).toEqual({ latitude: 90, longitude: -180 });
			expect(normalizeCoords(-95.5, 190.2)).toEqual({ latitude: -90, longitude: 180 });
		});

		it('handles non-finite values safely', () => {
			expect(normalizeCoords(Number.NaN, Number.POSITIVE_INFINITY)).toEqual({
				latitude: 0,
				longitude: 0
			});
		});
	});

	describe('buildGeoUri', () => {
		it('builds properly rounded and encoded geo URI', () => {
			expect(buildGeoUri(-6.4024844, 106.7942431, 'Depok Coffee Shop & Roastery')).toBe(
				'geo:-6.402484,106.794243?q=-6.402484,106.794243(Depok%20Coffee%20Shop%20%26%20Roastery)'
			);
		});

		it('falls back to formatted coordinates when label is empty', () => {
			expect(buildGeoUri(35.6762, 139.6503, '   ')).toBe(
				'geo:35.676200,139.650300?q=35.676200,139.650300(35.676200%2C%20139.650300)'
			);
		});

		it('clamps invalid coordinates before building URI', () => {
			expect(buildGeoUri(-99, 200, 'Edge')).toBe(
				'geo:-90.000000,180.000000?q=-90.000000,180.000000(Edge)'
			);
		});
	});

	describe('buildOsmWebUrl', () => {
		it('uses default zoom 16 and 6-decimal rounding', () => {
			expect(buildOsmWebUrl(-6.2088123, 106.8456129)).toBe(
				'https://www.openstreetmap.org/?mlat=-6.208812&mlon=106.845613#map=16/-6.208812/106.845613'
			);
		});

		it('respects custom zoom and clamps zoom bounds', () => {
			expect(buildOsmWebUrl(51.5072, -0.1276, 12)).toBe(
				'https://www.openstreetmap.org/?mlat=51.507200&mlon=-0.127600#map=12/51.507200/-0.127600'
			);
			expect(buildOsmWebUrl(0, 0, 99)).toBe(
				'https://www.openstreetmap.org/?mlat=0.000000&mlon=0.000000#map=19/0.000000/0.000000'
			);
			expect(buildOsmWebUrl(0, 0, 0)).toBe(
				'https://www.openstreetmap.org/?mlat=0.000000&mlon=0.000000#map=2/0.000000/0.000000'
			);
		});
	});

	describe('error code mapping', () => {
		it('maps W3C GeolocationPositionError numeric codes', () => {
			expect(mapGeolocationErrorCode(1)).toBe('PERMISSION_DENIED');
			expect(mapGeolocationErrorCode(2)).toBe('LOCATION_DISABLED');
			expect(mapGeolocationErrorCode(3)).toBe('TIMEOUT');
			expect(mapGeolocationErrorCode(0)).toBe('UNAVAILABLE');
			expect(mapGeolocationErrorCode(99)).toBe('UNAVAILABLE');
		});

		it('maps native Android error codes', () => {
			expect(mapNativeGeoErrorCode('PERMISSION_DENIED')).toBe('PERMISSION_DENIED');
			expect(mapNativeGeoErrorCode('LOCATION_DISABLED')).toBe('LOCATION_DISABLED');
			expect(mapNativeGeoErrorCode('TIMEOUT')).toBe('TIMEOUT');
			expect(mapNativeGeoErrorCode('OTHER')).toBe('UNAVAILABLE');
			expect(mapNativeGeoErrorCode(undefined)).toBe('UNAVAILABLE');
		});
	});
});
