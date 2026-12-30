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
	errorCode?: GeoErrorCode;
	errorMessage?: string;
}

interface NativeGeoResult {
	ok: boolean;
	latitude?: number;
	longitude?: number;
	accuracy?: number;
	provider?: string;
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
	if (code === 2) return 'LOCATION_DISABLED';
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

function getBrowserPosition(options: PositionOptions): Promise<GeolocationPosition> {
	return new Promise((resolve, reject) => {
		navigator.geolocation.getCurrentPosition(resolve, reject, options);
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
 * Desktop Tauri, and Web browsers with automatic low-accuracy retry on timeout/unavailable.
 */
export async function getCurrentPositionUnified(): Promise<UnifiedGeoResult> {
	if (isAndroidTauri()) {
		try {
			const res = await invoke<NativeGeoResult>('system_get_current_location');
			if (res.ok && typeof res.latitude === 'number' && typeof res.longitude === 'number') {
				const normalized = normalizeCoords(res.latitude, res.longitude);
				return {
					ok: true,
					latitude: normalized.latitude,
					longitude: normalized.longitude,
					accuracy: typeof res.accuracy === 'number' ? res.accuracy : undefined
				};
			}
			return {
				ok: false,
				errorCode: mapNativeGeoErrorCode(res.errorCode),
				errorMessage: res.errorMessage
			};
		} catch (err) {
			return {
				ok: false,
				errorCode: 'UNAVAILABLE',
				errorMessage: err instanceof Error ? err.message : String(err)
			};
		}
	}

	if (typeof navigator === 'undefined' || !navigator.geolocation) {
		return { ok: false, errorCode: 'UNAVAILABLE' };
	}

	try {
		const pos = await getBrowserPosition({
			enableHighAccuracy: true,
			timeout: 6000,
			maximumAge: 60_000
		});
		const normalized = normalizeCoords(pos.coords.latitude, pos.coords.longitude);
		return {
			ok: true,
			latitude: normalized.latitude,
			longitude: normalized.longitude,
			accuracy: pos.coords.accuracy
		};
	} catch (err) {
		const code = isGeoErrorLike(err) ? err.code : 0;
		if (code === 2 || code === 3) {
			try {
				const fallbackPos = await getBrowserPosition({
					enableHighAccuracy: false,
					timeout: 6000,
					maximumAge: 300_000
				});
				const normalized = normalizeCoords(
					fallbackPos.coords.latitude,
					fallbackPos.coords.longitude
				);
				return {
					ok: true,
					latitude: normalized.latitude,
					longitude: normalized.longitude,
					accuracy: fallbackPos.coords.accuracy
				};
			} catch (retryErr) {
				const retryCode = isGeoErrorLike(retryErr) ? retryErr.code : code;
				return {
					ok: false,
					errorCode: mapGeolocationErrorCode(retryCode),
					errorMessage:
						retryErr instanceof Error
							? retryErr.message
							: isGeoErrorLike(retryErr)
								? retryErr.message
								: undefined
				};
			}
		}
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
