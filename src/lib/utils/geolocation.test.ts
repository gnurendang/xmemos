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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	invoke: vi.fn(),
	isAndroidTauri: vi.fn(() => false),
	isDesktopTauri: vi.fn(() => false)
}));

vi.mock('@tauri-apps/api/core', () => ({
	invoke: mocks.invoke
}));

vi.mock('#lib/utils/platform.ts', () => ({
	isAndroidTauri: mocks.isAndroidTauri,
	isDesktopTauri: mocks.isDesktopTauri
}));

import {
	buildGeoUri,
	buildOsmWebUrl,
	getCurrentPositionUnified,
	getGeoErrorToastKey,
	mapGeolocationErrorCode,
	mapNativeGeoErrorCode,
	normalizeCoords
} from './geolocation.ts';

function setMockGeolocation(getCurrentPosition: unknown) {
	Object.defineProperty(globalThis, 'navigator', {
		configurable: true,
		value: {
			geolocation: {
				getCurrentPosition
			}
		}
	});
}

describe('geolocation utilities', () => {
	const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

	beforeEach(() => {
		mocks.invoke.mockReset();
		mocks.isAndroidTauri.mockReturnValue(false);
		mocks.isDesktopTauri.mockReturnValue(false);
	});

	afterEach(() => {
		vi.useRealTimers();
		if (originalNavigatorDescriptor) {
			Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
		} else {
			Reflect.deleteProperty(globalThis, 'navigator');
		}
	});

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
			expect(mapGeolocationErrorCode(2)).toBe('UNAVAILABLE');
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

		it('maps GeoErrorCode values to shared i18n toast keys', () => {
			expect(getGeoErrorToastKey('PERMISSION_DENIED')).toBe('map.gpsPermissionDenied');
			expect(getGeoErrorToastKey('LOCATION_DISABLED')).toBe('map.gpsDisabled');
			expect(getGeoErrorToastKey('TIMEOUT')).toBe('map.gpsTimeout');
			expect(getGeoErrorToastKey('UNAVAILABLE')).toBe('map.gpsUnavailable');
			expect(getGeoErrorToastKey(undefined)).toBe('map.gpsUnavailable');
		});
	});

	describe('getCurrentPositionUnified', () => {
		it('returns UNAVAILABLE immediately when signal is already aborted', async () => {
			const controller = new AbortController();
			controller.abort();
			const getCurrentPosition = vi.fn();
			setMockGeolocation(getCurrentPosition);

			const res = await getCurrentPositionUnified({ signal: controller.signal });

			expect(res.ok).toBe(false);
			expect(res.errorCode).toBe('UNAVAILABLE');
			expect(getCurrentPosition).not.toHaveBeenCalled();
		});

		it('resolves cleanly with UNAVAILABLE when aborted mid-flight', async () => {
			const controller = new AbortController();
			const getCurrentPosition = vi.fn(() => {
				// Never invokes success or error callback
			});
			setMockGeolocation(getCurrentPosition);

			const pending = getCurrentPositionUnified({ signal: controller.signal });
			controller.abort();
			const res = await pending;

			expect(res.ok).toBe(false);
			expect(res.errorCode).toBe('UNAVAILABLE');
		});

		it('resolves with TIMEOUT via outer JS safety guard if browser callback hangs', async () => {
			vi.useFakeTimers();
			const getCurrentPosition = vi.fn(() => {
				// Simulates stuck permission prompt or WebKitGTK GeoClue2 hang
			});
			setMockGeolocation(getCurrentPosition);

			const pending = getCurrentPositionUnified();
			await vi.advanceTimersByTimeAsync(7_000);
			const res = await pending;

			expect(res.ok).toBe(false);
			expect(res.errorCode).toBe('TIMEOUT');
			expect(getCurrentPosition).toHaveBeenCalledTimes(1);
		});

		it('uses fast low-accuracy path on desktop without GNSS cold-start retry', async () => {
			const getCurrentPosition = vi.fn(
				(
					success: PositionCallback,
					_error?: PositionErrorCallback | null,
					options?: PositionOptions
				) => {
					expect(options?.enableHighAccuracy).toBe(false);
					expect(options?.timeout).toBe(5_000);
					expect(options?.maximumAge).toBe(300_000);
					success({
						coords: {
							latitude: -6.4024844,
							longitude: 106.7942431,
							accuracy: 25
						}
					} as GeolocationPosition);
				}
			);
			setMockGeolocation(getCurrentPosition);

			const res = await getCurrentPositionUnified();

			expect(res).toEqual({
				ok: true,
				latitude: -6.402484,
				longitude: 106.794243,
				accuracy: 25
			});
			expect(getCurrentPosition).toHaveBeenCalledTimes(1);
		});

		it('forwards stale and ageMs from Android native plugin response', async () => {
			mocks.isAndroidTauri.mockReturnValue(true);
			mocks.invoke.mockResolvedValue({
				ok: true,
				latitude: -6.4024844,
				longitude: 106.7942431,
				accuracy: 42,
				provider: 'passive',
				stale: true,
				ageMs: 185_000
			});

			const res = await getCurrentPositionUnified();

			expect(mocks.invoke).toHaveBeenCalledWith('system_get_current_location');
			expect(res).toEqual({
				ok: true,
				latitude: -6.402484,
				longitude: 106.794243,
				accuracy: 42,
				stale: true,
				ageMs: 185_000
			});
		});

		it('honors AbortSignal on Android native path when aborted while awaiting invoke', async () => {
			mocks.isAndroidTauri.mockReturnValue(true);
			const controller = new AbortController();
			mocks.invoke.mockImplementation(() => new Promise(() => {}));

			const pending = getCurrentPositionUnified({ signal: controller.signal });
			controller.abort();
			const res = await pending;

			expect(res.ok).toBe(false);
			expect(res.errorCode).toBe('UNAVAILABLE');
		});
	});
});
