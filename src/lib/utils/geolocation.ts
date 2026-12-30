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

import { invoke } from '@tauri-apps/api/core';
import { isAndroidTauri, isDesktopTauri } from '#lib/utils/platform.ts';

export type GeoErrorCode = 'PERMISSION_DENIED' | 'LOCATION_DISABLED' | 'TIMEOUT' | 'UNAVAILABLE';

export interface UnifiedGeoResult {
	ok: boolean;
	latitude?: number;
	longitude?: number;
	accuracy?: number;
	stale?: boolean;
	ageMs?: number;
	errorCode?: GeoErrorCode;
	errorMessage?: string;
}

export type GeoErrorToastKey =
	| 'map.gpsPermissionDenied'
	| 'map.gpsDisabled'
	| 'map.gpsTimeout'
	| 'map.gpsUnavailable';

interface NativeGeoResult {
	ok: boolean;
	latitude?: number;
	longitude?: number;
	accuracy?: number;
	provider?: string;
	stale?: boolean;
	ageMs?: number;
	errorCode?: string;
	errorMessage?: string;
}

interface NativeOpenGeoResult {
	ok: boolean;
	openedWith?: 'geo' | 'web';
	errorMessage?: string;
}

function clampLatitude(lat: number): number {
	if (!Number.isFinite(lat)) return 0;
	return Math.max(-90, Math.min(90, lat));
}

function clampLongitude(lng: number): number {
	if (!Number.isFinite(lng)) return 0;
	return Math.max(-180, Math.min(180, lng));
}

/**
 * Clamp coordinates to valid geographic bounds and round to 6 decimal places.
 */
export function normalizeCoords(lat: number, lng: number): { latitude: number; longitude: number } {
	return {
		latitude: Number(clampLatitude(lat).toFixed(6)),
		longitude: Number(clampLongitude(lng).toFixed(6))
	};
}

/**
 * Map standard W3C GeolocationPositionError numeric codes to unified GeoErrorCode.
 */
export function mapGeolocationErrorCode(code: number): GeoErrorCode {
	if (code === 1) return 'PERMISSION_DENIED';
	if (code === 2) return 'UNAVAILABLE';
	if (code === 3) return 'TIMEOUT';
	return 'UNAVAILABLE';
}

/**
 * Normalize errorCode string returned by native Android LocationManager plugin.
 */
export function mapNativeGeoErrorCode(code?: string): GeoErrorCode {
	if (code === 'PERMISSION_DENIED') return 'PERMISSION_DENIED';
	if (code === 'LOCATION_DISABLED') return 'LOCATION_DISABLED';
	if (code === 'TIMEOUT') return 'TIMEOUT';
	return 'UNAVAILABLE';
}

/**
 * Map a unified GeoErrorCode to its shared i18n toast message key.
 */
export function getGeoErrorToastKey(code?: GeoErrorCode): GeoErrorToastKey {
	if (code === 'PERMISSION_DENIED') return 'map.gpsPermissionDenied';
	if (code === 'LOCATION_DISABLED') return 'map.gpsDisabled';
	if (code === 'TIMEOUT') return 'map.gpsTimeout';
	return 'map.gpsUnavailable';
}

/**
 * Build a standard RFC 5870 `geo:` URI compatible with OsmAnd and FOSS Android map apps.
 */
export function buildGeoUri(lat: number, lng: number, label: string): string {
	const normalized = normalizeCoords(lat, lng);
	const latStr = normalized.latitude.toFixed(6);
	const lngStr = normalized.longitude.toFixed(6);
	const trimmed = label.trim();
	const safeLabel = encodeURIComponent(trimmed || `${latStr}, ${lngStr}`);
	return `geo:${latStr},${lngStr}?q=${latStr},${lngStr}(${safeLabel})`;
}

/**
 * Build an OpenStreetMap web URL with clamped, 6-decimal rounded coordinates.
 */
export function buildOsmWebUrl(lat: number, lng: number, zoom = 16): string {
	const normalized = normalizeCoords(lat, lng);
	const latStr = normalized.latitude.toFixed(6);
	const lngStr = normalized.longitude.toFixed(6);
	const safeZoom = Number.isFinite(zoom) ? Math.max(2, Math.min(19, Math.round(zoom))) : 16;
	return `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lngStr}#map=${safeZoom}/${latStr}/${lngStr}`;
}

function getBrowserPosition(
	options: PositionOptions,
	signal?: AbortSignal
): Promise<GeolocationPosition> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject({ code: 0, message: 'Aborted' });
			return;
		}

		let settled = false;
		const safetyTimeoutMs = (typeof options.timeout === 'number' ? options.timeout : 5_000) + 1_500;
		let safetyTimer: ReturnType<typeof setTimeout> | null = null;

		const cleanup = () => {
			if (safetyTimer !== null) {
				clearTimeout(safetyTimer);
				safetyTimer = null;
			}
			signal?.removeEventListener('abort', handleAbort);
		};

		const settleResolve = (position: GeolocationPosition) => {
			if (settled) return;
			settled = true;
			cleanup();
			resolve(position);
		};

		const settleReject = (err: unknown) => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(err);
		};

		const handleAbort = () => {
			settleReject({ code: 0, message: 'Aborted' });
		};

		signal?.addEventListener('abort', handleAbort, { once: true });
		safetyTimer = setTimeout(() => {
			settleReject({ code: 3, message: 'Geolocation timed out' });
		}, safetyTimeoutMs);

		try {
			navigator.geolocation.getCurrentPosition(settleResolve, settleReject, options);
		} catch (err) {
			settleReject(err);
		}
	});
}

const NATIVE_GEO_OUTER_TIMEOUT_MS = 12_000;

function invokeWithAbort<T>(
	promise: Promise<T>,
	signal?: AbortSignal,
	timeoutMs = NATIVE_GEO_OUTER_TIMEOUT_MS
): Promise<T> {
	if (signal?.aborted) {
		return Promise.reject(new Error('Aborted'));
	}
	return new Promise<T>((resolve, reject) => {
		let settled = false;
		const cleanup = () => {
			clearTimeout(timer);
			signal?.removeEventListener('abort', handleAbort);
		};
		const handleAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(new Error('Aborted'));
		};
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(Object.assign(new Error('Native geolocation timeout'), { code: 3 }));
		}, timeoutMs);
		signal?.addEventListener('abort', handleAbort, { once: true });
		promise.then(
			(value) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(value);
			},
			(err: unknown) => {
				if (settled) return;
				settled = true;
				cleanup();
				reject(err);
			}
		);
	});
}

function isGeoErrorLike(err: unknown): err is { code: number; message?: string } {
	return (
		typeof err === 'object' &&
		err !== null &&
		'code' in err &&
		typeof (err as { code: unknown }).code === 'number'
	);
}

/**
 * Retrieve the user's current position across Android Tauri (100% FOSS LocationManager),
 * Desktop Tauri, and Web browsers with outer timeout safety guard and AbortSignal support.
 */
export async function getCurrentPositionUnified(options?: {
	signal?: AbortSignal;
}): Promise<UnifiedGeoResult> {
	const signal = options?.signal;
	if (signal?.aborted) {
		return { ok: false, errorCode: 'UNAVAILABLE', errorMessage: 'Aborted' };
	}

	if (isAndroidTauri()) {
		try {
			const res = await invokeWithAbort(
				invoke<NativeGeoResult>('system_get_current_location'),
				signal
			);
			if (signal?.aborted) {
				return { ok: false, errorCode: 'UNAVAILABLE', errorMessage: 'Aborted' };
			}
			if (res.ok && typeof res.latitude === 'number' && typeof res.longitude === 'number') {
				const normalized = normalizeCoords(res.latitude, res.longitude);
				const result: UnifiedGeoResult = {
					ok: true,
					latitude: normalized.latitude,
					longitude: normalized.longitude,
					accuracy: typeof res.accuracy === 'number' ? res.accuracy : undefined
				};
				if (typeof res.stale === 'boolean') result.stale = res.stale;
				if (typeof res.ageMs === 'number') result.ageMs = res.ageMs;
				return result;
			}
			return {
				ok: false,
				errorCode: mapNativeGeoErrorCode(res.errorCode),
				errorMessage: res.errorMessage
			};
		} catch (err) {
			return {
				ok: false,
				errorCode: isGeoErrorLike(err) ? mapGeolocationErrorCode(err.code) : 'UNAVAILABLE',
				errorMessage: err instanceof Error ? err.message : String(err)
			};
		}
	}

	if (typeof navigator === 'undefined' || !navigator.geolocation) {
		return { ok: false, errorCode: 'UNAVAILABLE' };
	}

	try {
		const pos = await getBrowserPosition(
			{
				enableHighAccuracy: false,
				timeout: 5_000,
				maximumAge: 300_000
			},
			signal
		);
		if (signal?.aborted) {
			return { ok: false, errorCode: 'UNAVAILABLE', errorMessage: 'Aborted' };
		}
		const normalized = normalizeCoords(pos.coords.latitude, pos.coords.longitude);
		return {
			ok: true,
			latitude: normalized.latitude,
			longitude: normalized.longitude,
			accuracy: pos.coords.accuracy
		};
	} catch (err) {
		if (signal?.aborted) {
			return { ok: false, errorCode: 'UNAVAILABLE', errorMessage: 'Aborted' };
		}
		const code = isGeoErrorLike(err) ? err.code : 0;
		return {
			ok: false,
			errorCode: mapGeolocationErrorCode(code),
			errorMessage:
				err instanceof Error ? err.message : isGeoErrorLike(err) ? err.message : undefined
		};
	}
}

/**
 * Open coordinates in an external map app (`geo:` intent on Android Tauri with OsmAnd/web fallback)
 * or directly in OpenStreetMap web on Desktop Tauri and Web browsers.
 */
export async function openExternalMapLocation(
	lat: number,
	lng: number,
	label: string
): Promise<'geo' | 'web'> {
	const normalized = normalizeCoords(lat, lng);
	const webUrl = buildOsmWebUrl(normalized.latitude, normalized.longitude);

	if (isAndroidTauri()) {
		try {
			const res = await invoke<NativeOpenGeoResult>('system_open_geo_location', {
				latitude: normalized.latitude,
				longitude: normalized.longitude,
				label
			});
			if (res.ok && res.openedWith === 'geo') {
				return 'geo';
			}
			if (res.ok && res.openedWith === 'web') {
				return 'web';
			}
		} catch {
			// Fall through to opener web URL fallback
		}
		try {
			await invoke('plugin:opener|open_url', { url: webUrl });
			return 'web';
		} catch {
			if (typeof window !== 'undefined') {
				window.open(webUrl, '_blank', 'noopener,noreferrer');
			}
			return 'web';
		}
	}

	if (isDesktopTauri()) {
		try {
			await invoke('plugin:opener|open_url', { url: webUrl });
			return 'web';
		} catch {
			if (typeof window !== 'undefined') {
				window.open(webUrl, '_blank', 'noopener,noreferrer');
			}
			return 'web';
		}
	}

	if (typeof window !== 'undefined') {
		window.open(webUrl, '_blank', 'noopener,noreferrer');
	}
	return 'web';
}
