<!--
  Copyright (C) 2026 Xmemos Contributors

  This file is part of Xmemos.

  Xmemos is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  Xmemos is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with Xmemos. If not, see https://www.gnu.org/licenses/.

  SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script lang="ts">
	import { i18n } from '#lib/i18n/index.svelte.ts';
	import { onDestroy, untrack } from 'svelte';
	import {
		Bold,
		CheckSquare,
		Clock,
		Code,
		Columns2,
		Eye,
		FileCode2,
		Hash,
		Heading2,
		Italic,
		Link2,
		List,
		ListOrdered,
		LocateFixed,
		MapPin,
		Paperclip,
		PencilLine,
		Quote,
		Redo2,
		RotateCcw,
		Sigma,
		Strikethrough,
		Undo2,
		UploadCloud,
		X
	} from 'lucide-svelte';

	import { memoApi } from '#lib/api/memo.ts';
	import { resourceApi } from '#lib/api/resource.ts';
	import { systemApi } from '#lib/api/system.ts';
	import type { MemoLocation, MemoView, MemoVisibility } from '#lib/types/memo.ts';
	import type { Resource } from '#lib/types/resource.ts';
	import { confirmDeleteState } from '#lib/state/confirm-delete.svelte.ts';
	import { memosState } from '#lib/state/memos.svelte.ts';
	import { shortcutsState } from '#lib/state/shortcuts.svelte.ts';
	import { toastState } from '#lib/state/toast.svelte.ts';
	import { isCoordinateOnlyLabel, reverseGeocodeNearestPlace } from '#lib/utils/geocode.ts';
	import {
		formatCurrentLocalDateTimeInput,
		formatDateKeyWithCurrentTime,
		formatLocalDateTimeInput,
		parseLocalDateTimeInput
	} from '#lib/utils/date.ts';
	import { keyboardState } from '#lib/utils/keyboard.svelte.ts';
	import {
		EditorHistory,
		cycleHeading,
		detectActiveFormats,
		handleSmartEnter,
		indentSelection,
		insertCodeBlock,
		insertMathBlock,
		insertSmartLink,
		toggleInlineWrap,
		toggleLinePrefix,
		type EditorSelection,
		type LinePrefixKind
	} from '#lib/utils/markdown-editor.ts';
	import { prepareSmartUpload } from '#lib/utils/media-compress.ts';
	import MemoContent from './MemoContent.svelte';
	import AttachmentGrid from '#lib/components/media/AttachmentGrid.svelte';
	import AttachmentPreviewStrip, {
		type UploadProgressItem
	} from '#lib/components/media/AttachmentPreviewStrip.svelte';

	type EditorTab = 'write' | 'split' | 'preview';

	interface EditorSnapshot {
		content: string;
		visibility: MemoVisibility;
		locationLabel: string;
		locationLat: string;
		locationLng: string;
		customDateStr: string;
		useCustomTimestamp: boolean;
		resourceIds: string;
	}

	interface Props {
		opened: boolean;
		editingMemo?: MemoView | null;
		parentMemoId?: number | null;
		isComment?: boolean;
		initialDate?: string | null;
		initialLocation?: MemoLocation | null;
		onClose: () => void;
		onSaved?: (saved: MemoView) => void;
	}

	let {
		opened,
		editingMemo = null,
		parentMemoId = null,
		isComment = false,
		initialDate = null,
		initialLocation = null,
		onClose,
		onSaved
	}: Props = $props();

	let isCommentMode = $derived(
		Boolean(parentMemoId) ||
			isComment ||
			Boolean(
				editingMemo?.relations.some((r) => r.memoId === editingMemo?.memo.id && r.type === 'COMMENT')
			)
	);

	let editorTab = $state<EditorTab>('write');
	let content = $state('');
	let visibility = $state<MemoVisibility>('PRIVATE');
	let customDateStr = $state('');
	let originalDateStr = $state('');
	let useCustomTimestamp = $state(false);
	let timestampEditorOpen = $state(false);
	let locationPickerOpened = $state(false);
	let locationLabel = $state('');
	let locationLat = $state('');
	let locationLng = $state('');
	let hadOriginalLocation = $state(false);
	let locatingGps = $state(false);
	let attachedResources = $state<Resource[]>([]);
	let localPreviewUrls = $state<Map<number, string>>(new Map());
	let activeUploads = $state<UploadProgressItem[]>([]);
	let uploadingCount = $derived(activeUploads.length);
	let maxUploadSizeMb = $state<number>(32);
	let uploadValidationError = $state<string | null>(null);
	let dragActive = $state(false);
	let saving = $state(false);
	let confirmDiscard = $state(false);
	let selStart = $state(0);
	let selEnd = $state(0);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let textareaEl = $state<HTMLTextAreaElement | null>(null);

	const history = new EditorHistory({ content: '', start: 0, end: 0 }, 100);
	let canUndo = $state(false);
	let canRedo = $state(false);
	let typingHistoryTimer: ReturnType<typeof setTimeout> | null = null;

	let initialSnapshot = $state<EditorSnapshot | null>(null);

	function captureSnapshot(): EditorSnapshot {
		return {
			content,
			visibility,
			locationLabel,
			locationLat,
			locationLng,
			customDateStr,
			useCustomTimestamp,
			resourceIds: attachedResources.map((r) => r.id).join(',')
		};
	}

	let isDirty = $derived.by((): boolean => {
		if (!opened || !initialSnapshot) return false;
		const cur = captureSnapshot();
		return (
			cur.content !== initialSnapshot.content ||
			cur.visibility !== initialSnapshot.visibility ||
			cur.locationLabel !== initialSnapshot.locationLabel ||
			cur.locationLat !== initialSnapshot.locationLat ||
			cur.locationLng !== initialSnapshot.locationLng ||
			cur.customDateStr !== initialSnapshot.customDateStr ||
			cur.useCustomTimestamp !== initialSnapshot.useCustomTimestamp ||
			cur.resourceIds !== initialSnapshot.resourceIds
		);
	});

	let activeFormats = $derived(detectActiveFormats(content, selStart, selEnd));
	let charCount = $derived(content.length);

	const mod = $derived(shortcutsState.modKey);
	const modSep = $derived(shortcutsState.isMac ? '' : '+');

	function syncHistoryFlags(): void {
		canUndo = history.canUndo;
		canRedo = history.canRedo;
	}

	function syncSelection(): void {
		if (!textareaEl) return;
		selStart = textareaEl.selectionStart;
		selEnd = textareaEl.selectionEnd;
	}

	function flushPendingTypingHistory(): void {
		if (typingHistoryTimer) {
			clearTimeout(typingHistoryTimer);
			typingHistoryTimer = null;
			history.push({ content, start: selStart, end: selEnd });
			syncHistoryFlags();
		}
	}

	function scheduleTypingHistory(): void {
		if (typingHistoryTimer) clearTimeout(typingHistoryTimer);
		typingHistoryTimer = setTimeout(() => {
			typingHistoryTimer = null;
			history.push({ content, start: selStart, end: selEnd });
			syncHistoryFlags();
		}, 350);
	}

	function applyEditorResult(next: EditorSelection): void {
		flushPendingTypingHistory();
		history.push({ content, start: selStart, end: selEnd });
		content = next.content;
		selStart = next.start;
		selEnd = next.end;
		history.push(next);
		syncHistoryFlags();
		queueMicrotask(() => {
			if (textareaEl) {
				textareaEl.focus();
				textareaEl.setSelectionRange(next.start, next.end);
			}
		});
	}

	function ensureWritableTab(): void {
		if (editorTab === 'preview') {
			editorTab = 'write';
		}
	}

	function handleUndo(): void {
		flushPendingTypingHistory();
		const prev = history.undo();
		if (!prev) return;
		ensureWritableTab();
		content = prev.content;
		selStart = prev.start;
		selEnd = prev.end;
		syncHistoryFlags();
		queueMicrotask(() => {
			textareaEl?.focus();
			textareaEl?.setSelectionRange(prev.start, prev.end);
		});
	}

	function handleRedo(): void {
		flushPendingTypingHistory();
		const next = history.redo();
		if (!next) return;
		ensureWritableTab();
		content = next.content;
		selStart = next.start;
		selEnd = next.end;
		syncHistoryFlags();
		queueMicrotask(() => {
			textareaEl?.focus();
			textareaEl?.setSelectionRange(next.start, next.end);
		});
	}

	let parsedLocation = $derived.by((): MemoLocation | null => {
		const lat = Number.parseFloat(locationLat);
		const lng = Number.parseFloat(locationLng);
		if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
		if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
		return {
			placeholder: locationLabel.trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
			latitude: lat,
			longitude: lng
		};
	});

	function clearLocation(): void {
		locationLabel = '';
		locationLat = '';
		locationLng = '';
		locationPickerOpened = false;
	}

	let resolvingPlace = $state(false);
	let autoFilledLocationLabel = $state(true);
	let geocodeSeq = 0;

	async function resolveLocationLabel(
		lat: number,
		lng: number,
		forceOverwrite = false
	): Promise<void> {
		const shouldUpdate =
			forceOverwrite || autoFilledLocationLabel || isCoordinateOnlyLabel(locationLabel);
		if (!shouldUpdate) return;
		const seq = ++geocodeSeq;
		resolvingPlace = true;
		const place = await reverseGeocodeNearestPlace(lat, lng, i18n.bcp47);
		if (seq !== geocodeSeq) return;
		resolvingPlace = false;
		if (place) {
			locationLabel = place;
			autoFilledLocationLabel = true;
		} else if (!locationLabel.trim()) {
			locationLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
			autoFilledLocationLabel = true;
		}
	}

	function detectCurrentLocation(): void {
		if (typeof navigator === 'undefined' || !navigator.geolocation) {
			toastState.show(i18n.t('map.gpsUnavailable'), 'info');
			return;
		}
		locatingGps = true;
		navigator.geolocation.getCurrentPosition(
			(pos) => {
				locationLat = pos.coords.latitude.toFixed(6);
				locationLng = pos.coords.longitude.toFixed(6);
				locatingGps = false;
				void resolveLocationLabel(pos.coords.latitude, pos.coords.longitude);
			},
			() => {
				locatingGps = false;
				toastState.show(i18n.t('map.gpsUnavailable'), 'info');
			},
			{ enableHighAccuracy: true, timeout: 8000 }
		);
	}

	let customTimestampKind = $derived.by((): 'past' | 'future' | null => {
		if (!useCustomTimestamp || !customDateStr) return null;
		const parsed = parseLocalDateTimeInput(customDateStr);
		if (parsed === undefined) return null;
		const diff = parsed - Math.floor(Date.now() / 1000);
		if (diff < -120) return 'past';
		if (diff > 120) return 'future';
		return null;
	});

	let activeTagPrefix = $derived.by(() => {
		const beforeCursor = content.slice(0, selEnd);
		const match = /(?:^|\s)#([\w\-/]*)$/.exec(beforeCursor);
		return match ? (match[1] ?? '') : null;
	});

	let tagSuggestions = $derived.by(() => {
		if (activeTagPrefix === null) return [];
		const q = activeTagPrefix.toLowerCase();
		return memosState.tags.filter((t) => t.name.toLowerCase().startsWith(q)).slice(0, 6);
	});

	function revokeAllPreviewUrls(): void {
		const current = untrack(() => localPreviewUrls);
		if (current.size === 0) return;
		for (const url of current.values()) {
			URL.revokeObjectURL(url);
		}
		localPreviewUrls = new Map();
	}

	function revokePreviewUrl(resourceId: number): void {
		const existing = localPreviewUrls.get(resourceId);
		if (existing) {
			URL.revokeObjectURL(existing);
			const next = new Map(localPreviewUrls);
			next.delete(resourceId);
			localPreviewUrls = next;
		}
	}

	function requestClose(): void {
		if (saving) return;
		if (isDirty) {
			confirmDiscard = true;
			return;
		}
		confirmDiscard = false;
		onClose();
	}

	async function confirmDiscardAndClose(): Promise<void> {
		confirmDiscard = false;
		if (!editingMemo && !parentMemoId) {
			await memoApi.saveDraft('', visibility, [], []).catch(() => {});
		}
		revokeAllPreviewUrls();
		onClose();
	}

	// Dialog-level Escape keydown listener (yields to Shortcuts cheatsheet and ConfirmDelete modal)
	$effect(() => {
		if (!opened || typeof window === 'undefined') return;
		const onWindowKeydown = (event: KeyboardEvent): void => {
			if (event.key !== 'Escape' || event.isComposing) return;
			if (shortcutsState.cheatsheetOpened || confirmDeleteState.pending !== null) return;
			event.preventDefault();
			event.stopPropagation();
			if (confirmDiscard) {
				confirmDiscard = false;
				return;
			}
			requestClose();
		};
		window.addEventListener('keydown', onWindowKeydown);
		return () => window.removeEventListener('keydown', onWindowKeydown);
	});

	let draftTimer: ReturnType<typeof setTimeout> | null = null;

	onDestroy(() => {
		if (draftTimer) clearTimeout(draftTimer);
		if (typingHistoryTimer) clearTimeout(typingHistoryTimer);
		revokeAllPreviewUrls();
	});

	$effect(() => {
		if (!opened) return;
		const curEditing = editingMemo;
		const curInitialDate = initialDate;
		const curInitialLocation = initialLocation;
		void [curEditing, curInitialDate, curInitialLocation];
		untrack(() => {
			editorTab = 'write';
			dragActive = false;
			confirmDiscard = false;
			timestampEditorOpen = false;
			uploadValidationError = null;
			selStart = 0;
			selEnd = 0;

			void systemApi
				.listSettings()
				.then((settings) => {
					const found = settings.find((s) => s.name === 'max-upload-size-mb');
					if (found) {
						const parsed = Number.parseInt(found.value, 10);
						if (Number.isFinite(parsed) && parsed >= 0) {
							maxUploadSizeMb = parsed;
						}
					}
				})
				.catch(() => {});

			if (curEditing) {
				revokeAllPreviewUrls();
				content = curEditing.memo.content;
				visibility = curEditing.memo.visibility;
				attachedResources = [...curEditing.resources];
				const formatted = formatLocalDateTimeInput(curEditing.memo.createdTs);
				customDateStr = formatted;
				originalDateStr = formatted;
				useCustomTimestamp = true;
				const existingLoc = curEditing.memo.payload.location;
				if (existingLoc) {
					locationLabel = existingLoc.placeholder || '';
					locationLat = String(existingLoc.latitude);
					locationLng = String(existingLoc.longitude);
					hadOriginalLocation = true;
				} else {
					locationLabel = '';
					locationLat = '';
					locationLng = '';
					hadOriginalLocation = false;
				}
				locationPickerOpened = false;
				selStart = content.length;
				selEnd = content.length;
				history.reset({ content, start: selStart, end: selEnd });
				syncHistoryFlags();
				initialSnapshot = captureSnapshot();
			} else {
				originalDateStr = '';
				if (curInitialDate) {
					customDateStr = formatDateKeyWithCurrentTime(curInitialDate);
					useCustomTimestamp = true;
				} else {
					customDateStr = '';
					useCustomTimestamp = false;
				}
				if (curInitialLocation) {
					locationLabel = curInitialLocation.placeholder || '';
					locationLat = String(curInitialLocation.latitude);
					locationLng = String(curInitialLocation.longitude);
					autoFilledLocationLabel = isCoordinateOnlyLabel(locationLabel);
					locationPickerOpened = true;
					if (autoFilledLocationLabel) {
						void resolveLocationLabel(
							curInitialLocation.latitude,
							curInitialLocation.longitude,
							true
						);
					}
				} else {
					locationLabel = '';
					locationLat = '';
					locationLng = '';
					locationPickerOpened = false;
				}
				hadOriginalLocation = false;
				attachedResources = [];
				revokeAllPreviewUrls();
				content = '';
				history.reset({ content: '', start: 0, end: 0 });
				syncHistoryFlags();
				initialSnapshot = captureSnapshot();
				void memoApi
					.loadDraft()
					.then((draft) => {
						if (draft && !editingMemo) {
							content = draft.content;
							visibility = draft.visibility;
							selStart = draft.content.length;
							selEnd = draft.content.length;
							history.reset({ content: draft.content, start: selStart, end: selEnd });
							syncHistoryFlags();
						}
						initialSnapshot = captureSnapshot();
					})
					.catch(() => {
						initialSnapshot = captureSnapshot();
					});
			}

			queueMicrotask(() => {
				textareaEl?.focus();
			});
		});
	});

	// Autosave draft to xmemos_local.db when composing a new memo
	$effect(() => {
		if (!opened || editingMemo || parentMemoId) return;
		const currentContent = content;
		const currentVis = visibility;
		const resIds = attachedResources.map((r) => r.id);
		if (draftTimer) clearTimeout(draftTimer);
		draftTimer = setTimeout(() => {
			void memoApi.saveDraft(currentContent, currentVis, resIds, []).catch(() => {});
		}, 450);
	});

	function insertInlineFormat(marker: string): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(toggleInlineWrap(content, start, end, marker));
	}

	function insertPrefixFormat(kind: LinePrefixKind): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(toggleLinePrefix(content, start, end, kind));
	}

	function applyHeadingCycle(): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(cycleHeading(content, start, end));
	}

	function setExplicitHeadingLevel(level: 0 | 1 | 2 | 3): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		const lineStart = content.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
		const lineEndIdx = content.indexOf('\n', end);
		const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
		const line = content.slice(lineStart, lineEnd);
		const cleaned = line.replace(/^#{1,6}[ \t]+/, '');
		const prefix = level === 0 ? '' : `${'#'.repeat(level)} `;
		const nextLine = `${prefix}${cleaned}`;
		const nextContent = content.slice(0, lineStart) + nextLine + content.slice(lineEnd);
		const cursor = lineStart + nextLine.length;
		applyEditorResult({ content: nextContent, start: cursor, end: cursor });
	}

	function insertTagTrigger(): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		const before = content.slice(0, start);
		const after = content.slice(end);
		const selected = content.slice(start, end);
		const prefix = before.length > 0 && !/\s$/.test(before) ? ' #' : '#';
		const nextContent = `${before}${prefix}${selected}${after}`;
		const cursor = start + prefix.length + selected.length;
		applyEditorResult({ content: nextContent, start: cursor, end: cursor });
	}

	function applyTagSuggestion(tag: string): void {
		const before = content.slice(0, selEnd);
		const after = content.slice(selEnd);
		const replaced = before.replace(/(^|\s)#[\w\-/]*$/, `$1#${tag} `);
		applyEditorResult({
			content: replaced + after,
			start: replaced.length,
			end: replaced.length
		});
	}

	function handleSmartLink(): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(insertSmartLink(content, start, end));
	}

	function handleCodeBlock(): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(insertCodeBlock(content, start, end));
	}

	function handleMathBlock(): void {
		ensureWritableTab();
		const start = textareaEl?.selectionStart ?? selStart;
		const end = textareaEl?.selectionEnd ?? selEnd;
		applyEditorResult(insertMathBlock(content, start, end));
	}

	function checkUploadSizeLimit(filename: string, sizeBytes: number): boolean {
		if (maxUploadSizeMb <= 0) return true;
		const limitBytes = maxUploadSizeMb * 1024 * 1024;
		if (sizeBytes > limitBytes) {
			const actualMb = (sizeBytes / (1024 * 1024)).toFixed(1);
			const msg = i18n.t('editor.uploadSizeExceeded', {
				filename,
				size: actualMb,
				limit: String(maxUploadSizeMb)
			});
			uploadValidationError = msg;
			toastState.show(msg, 'error');
			return false;
		}
		return true;
	}

	function startProgressTicker(uploadId: string, maxPercent = 92): ReturnType<typeof setInterval> {
		return setInterval(() => {
			activeUploads = activeUploads.map((item) =>
				item.id === uploadId && item.percent < maxPercent
					? {
							...item,
							percent: Math.min(
								maxPercent,
								item.percent + Math.max(2, (maxPercent - item.percent) * 0.18)
							)
						}
					: item
			);
		}, 180);
	}

	function updateUploadItem(uploadId: string, patch: Partial<UploadProgressItem>): void {
		activeUploads = activeUploads.map((item) =>
			item.id === uploadId ? { ...item, ...patch } : item
		);
	}

	function removeUploadItem(uploadId: string): void {
		activeUploads = activeUploads.filter((item) => item.id !== uploadId);
	}

	let uploadSeq = 0;

	function createUploadId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `${Date.now()}-${++uploadSeq}`;
	}

	async function uploadFiles(files: File[]): Promise<void> {
		if (files.length === 0) return;
		uploadValidationError = null;
		const validFiles = files.filter((file) => checkUploadSizeLimit(file.name, file.size));
		if (validFiles.length === 0) return;

		for (const file of validFiles) {
			const uploadId = createUploadId();
			const isCompressible = file.type.startsWith('image/') || file.type.startsWith('video/');
			activeUploads = [
				...activeUploads,
				{
					id: uploadId,
					filename: file.name,
					sizeBytes: file.size,
					percent: 12,
					stage: isCompressible ? 'compressing' : 'uploading'
				}
			];
			const ticker = startProgressTicker(uploadId, 92);
			const shouldPreviewObjectUrl =
				file.type.startsWith('image/') ||
				file.type.startsWith('video/') ||
				file.type.startsWith('audio/');
			const objectUrl = shouldPreviewObjectUrl ? URL.createObjectURL(file) : null;
			try {
				const prepared = await prepareSmartUpload(file);
				updateUploadItem(uploadId, { stage: 'uploading', percent: 62 });
				const res = await resourceApi.uploadBytes({
					filename: prepared.filename,
					mimeType: prepared.mimeType,
					base64Data: prepared.base64Data
				});
				updateUploadItem(uploadId, { percent: 100 });
				if (objectUrl) {
					const next = new Map(localPreviewUrls);
					next.set(res.id, objectUrl);
					localPreviewUrls = next;
				}
				attachedResources = [...attachedResources, res];
				toastState.show(`Attached ${res.filename}`, 'success');
			} catch (err) {
				if (objectUrl) URL.revokeObjectURL(objectUrl);
				const msg = err instanceof Error ? err.message : String(err);
				uploadValidationError = msg;
				toastState.show(`Upload failed: ${msg}`, 'error');
			} finally {
				clearInterval(ticker);
				removeUploadItem(uploadId);
			}
		}
	}

	async function handlePickAttachment(): Promise<void> {
		uploadValidationError = null;
		try {
			const picked = await resourceApi.pickDocument(
				['image/*', 'video/*', 'audio/*', 'application/pdf', '*/*'],
				true
			);
			if (!picked.cancelled && picked.localPath && picked.filename) {
				if (picked.size > 0 && !checkUploadSizeLimit(picked.filename, picked.size)) {
					return;
				}
				const uploadId = createUploadId();
				const isCompressible = Boolean(
					picked.mimeType?.startsWith('image/') || picked.mimeType?.startsWith('video/')
				);
				activeUploads = [
					...activeUploads,
					{
						id: uploadId,
						filename: picked.filename,
						sizeBytes: picked.size ?? 0,
						percent: 20,
						stage: isCompressible ? 'compressing' : 'uploading'
					}
				];
				const ticker = startProgressTicker(uploadId, 92);
				try {
					const res = await resourceApi.importFile({
						localPath: picked.localPath,
						filename: picked.filename,
						mimeType: picked.mimeType ?? undefined
					});
					updateUploadItem(uploadId, { percent: 100 });
					attachedResources = [...attachedResources, res];
					toastState.show(`Attached ${res.filename}`, 'success');
				} catch (err) {
					const msg = err instanceof Error ? err.message : String(err);
					uploadValidationError = msg;
					toastState.show(`Upload failed: ${msg}`, 'error');
				} finally {
					clearInterval(ticker);
					removeUploadItem(uploadId);
				}
				return;
			}
		} catch {
			// Fallback to HTML file input on desktop/browser
		}
		fileInputEl?.click();
	}

	async function handleFileInputChange(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const files = input.files ? Array.from(input.files) : [];
		input.value = '';
		await uploadFiles(files);
	}

	async function handlePaste(event: ClipboardEvent): Promise<void> {
		const items = event.clipboardData?.files;
		if (!items || items.length === 0) return;
		const files = Array.from(items);
		if (files.length > 0) {
			event.preventDefault();
			await uploadFiles(files);
		}
	}

	async function handleDrop(event: DragEvent): Promise<void> {
		event.preventDefault();
		dragActive = false;
		const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
		if (files.length > 0) {
			await uploadFiles(files);
		}
	}

	function handleRemoveAttachment(resourceId: number): void {
		revokePreviewUrl(resourceId);
		attachedResources = attachedResources.filter((r) => r.id !== resourceId);
	}

	function handleTextareaInput(): void {
		syncSelection();
		scheduleTypingHistory();
	}

	function handleEditorKeydown(event: KeyboardEvent): void {
		if (event.isComposing) return;
		const hasMod = event.metaKey || event.ctrlKey;
		const lower = event.key.toLowerCase();

		// Official Memos 2026 Editor Keymap + Undo/Redo + Smart Link
		if (hasMod && event.key === 'Enter') {
			event.preventDefault();
			event.stopPropagation();
			void handleSubmit();
			return;
		}
		if (hasMod && event.shiftKey && !event.altKey && lower === 'p') {
			event.preventDefault();
			editorTab = editorTab === 'preview' ? 'write' : 'preview';
			return;
		}
		if (hasMod && !event.altKey && lower === 'z') {
			event.preventDefault();
			if (event.shiftKey) {
				handleRedo();
			} else {
				handleUndo();
			}
			return;
		}
		if (hasMod && !event.shiftKey && !event.altKey && lower === 'y') {
			event.preventDefault();
			handleRedo();
			return;
		}
		if (hasMod && !event.shiftKey && !event.altKey) {
			if (lower === 'b') {
				event.preventDefault();
				insertInlineFormat('**');
				return;
			}
			if (lower === 'i') {
				event.preventDefault();
				insertInlineFormat('*');
				return;
			}
			if (lower === 'e') {
				event.preventDefault();
				insertInlineFormat('`');
				return;
			}
			if (lower === 'k') {
				event.preventDefault();
				event.stopPropagation();
				handleSmartLink();
				return;
			}
		}
		if (hasMod && event.shiftKey && !event.altKey) {
			if (lower === 's') {
				event.preventDefault();
				insertInlineFormat('~~');
				return;
			}
			if (event.code === 'Digit7' || event.key === '&' || event.key === '7') {
				event.preventDefault();
				insertPrefixFormat('ordered');
				return;
			}
			if (event.code === 'Digit8' || event.key === '*' || event.key === '8') {
				event.preventDefault();
				insertPrefixFormat('bullet');
				return;
			}
			if (event.code === 'Digit9' || event.key === '(' || event.key === '9') {
				event.preventDefault();
				insertPrefixFormat('checklist');
				return;
			}
		}
		if (hasMod && event.altKey && !event.shiftKey) {
			if (event.code === 'Digit1' || event.key === '1') {
				event.preventDefault();
				setExplicitHeadingLevel(1);
				return;
			}
			if (event.code === 'Digit2' || event.key === '2') {
				event.preventDefault();
				setExplicitHeadingLevel(2);
				return;
			}
			if (event.code === 'Digit3' || event.key === '3') {
				event.preventDefault();
				setExplicitHeadingLevel(3);
				return;
			}
			if (event.code === 'Digit0' || event.key === '0') {
				event.preventDefault();
				setExplicitHeadingLevel(0);
				return;
			}
			if (lower === 'c' || event.code === 'KeyC') {
				event.preventDefault();
				handleCodeBlock();
				return;
			}
		}
		if (event.key === 'Enter' && !hasMod && !event.shiftKey && !event.altKey && textareaEl) {
			const smart = handleSmartEnter(content, textareaEl.selectionStart, textareaEl.selectionEnd);
			if (smart) {
				event.preventDefault();
				applyEditorResult(smart);
				return;
			}
		}
		if (event.key === 'Tab' && textareaEl) {
			event.preventDefault();
			const next = indentSelection(
				content,
				textareaEl.selectionStart,
				textareaEl.selectionEnd,
				event.shiftKey
			);
			applyEditorResult(next);
		}
	}

	async function handleSubmit(): Promise<void> {
		if (uploadingCount > 0) {
			toastState.show('Please wait for attachments to finish uploading', 'info');
			return;
		}
		if (!content.trim() && attachedResources.length === 0) {
			toastState.show('Write something or attach media first', 'info');
			return;
		}
		saving = true;
		try {
			const parsedTs =
				useCustomTimestamp && customDateStr ? parseLocalDateTimeInput(customDateStr) : undefined;
			const createdTs = parsedTs !== undefined && !Number.isNaN(parsedTs) ? parsedTs : undefined;
			const resourceIds = attachedResources.map((r) => r.id);

			let finalLocation = parsedLocation ? { ...parsedLocation } : undefined;
			if (finalLocation && isCoordinateOnlyLabel(finalLocation.placeholder)) {
				const resolved = await reverseGeocodeNearestPlace(
					finalLocation.latitude,
					finalLocation.longitude,
					i18n.bcp47
				);
				if (resolved) {
					finalLocation.placeholder = resolved;
					locationLabel = resolved;
				}
			}

			let saved: MemoView;
			if (editingMemo) {
				const timestampChanged = useCustomTimestamp && customDateStr !== originalDateStr;
				saved = await memoApi.update({
					id: editingMemo.memo.id,
					content,
					visibility,
					createdTs: timestampChanged ? createdTs : undefined,
					location: finalLocation,
					clearLocation: hadOriginalLocation && !parsedLocation,
					resourceIds
				});
				memosState.replaceItem(saved);
				toastState.show(i18n.t('editor.updated'), 'success');
			} else if (parentMemoId) {
				saved = await memoApi.create({
					content,
					visibility,
					resourceIds,
					parentMemoId
				});
				toastState.show('Comment posted', 'success');
			} else {
				saved = await memosState.createMemo({
					content,
					visibility,
					createdTs: Number.isNaN(createdTs) ? undefined : createdTs,
					location: finalLocation,
					resourceIds
				});
				await memoApi.saveDraft('', visibility, [], []).catch(() => {});
				toastState.show('Memo saved offline', 'success');
			}
			content = '';
			attachedResources = [];
			confirmDiscard = false;
			revokeAllPreviewUrls();
			onSaved?.(saved);
			onClose();
		} catch (err) {
			toastState.show(err instanceof Error ? err.message : String(err), 'error');
		} finally {
			saving = false;
		}
	}

	const toolbarBtnBase =
		'flex h-11 w-11 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer';
	const toolbarBtnInactive =
		'xm-text-secondary hover:bg-[var(--xm-surface-hover)] hover:text-[var(--xm-text-primary)]';
	const toolbarBtnActive = 'bg-[var(--xm-accent-soft)] xm-text-accent';
</script>

{#snippet formattingToolbar(compact: boolean)}
	<div
		class="no-scrollbar flex flex-nowrap items-center gap-0.5 overflow-x-auto {compact
			? 'px-2 py-1'
			: 'rounded-xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] px-1.5 py-1'}"
		role="toolbar"
		aria-label="Markdown formatting toolbar"
	>
		<!-- History Group -->
		<button
			type="button"
			disabled={!canUndo}
			aria-label={i18n.t('editor.undo')}
			title={`${i18n.t('editor.undo')} (${mod}${modSep}Z)`}
			class="{toolbarBtnBase} {toolbarBtnInactive} disabled:opacity-35 disabled:cursor-not-allowed"
			onclick={handleUndo}
		>
			<Undo2 class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			disabled={!canRedo}
			aria-label={i18n.t('editor.redo')}
			title={`${i18n.t('editor.redo')} (${mod}${modSep}⇧Z)`}
			class="{toolbarBtnBase} {toolbarBtnInactive} disabled:opacity-35 disabled:cursor-not-allowed"
			onclick={handleRedo}
		>
			<Redo2 class="h-4 w-4" aria-hidden="true" />
		</button>

		<span class="mx-1 h-4 w-px shrink-0 bg-[var(--xm-divider)]" aria-hidden="true"></span>

		<!-- Inline Formatting Group -->
		<button
			type="button"
			aria-label="Bold"
			aria-pressed={activeFormats.bold}
			title={`Bold (${mod}${modSep}B)`}
			class="{toolbarBtnBase} {activeFormats.bold ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertInlineFormat('**')}
		>
			<Bold class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label="Italic"
			aria-pressed={activeFormats.italic}
			title={`Italic (${mod}${modSep}I)`}
			class="{toolbarBtnBase} {activeFormats.italic ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertInlineFormat('*')}
		>
			<Italic class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label={i18n.t('editor.strikethrough')}
			aria-pressed={activeFormats.strikethrough}
			title={`${i18n.t('editor.strikethrough')} (${mod}${modSep}⇧S)`}
			class="{toolbarBtnBase} {activeFormats.strikethrough ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertInlineFormat('~~')}
		>
			<Strikethrough class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label="Inline code"
			aria-pressed={activeFormats.code}
			title={`Inline code (${mod}${modSep}E)`}
			class="{toolbarBtnBase} {activeFormats.code ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertInlineFormat('`')}
		>
			<Code class="h-4 w-4" aria-hidden="true" />
		</button>

		<span class="mx-1 h-4 w-px shrink-0 bg-[var(--xm-divider)]" aria-hidden="true"></span>

		<!-- Structure / List Group -->
		<button
			type="button"
			aria-label="Heading"
			aria-pressed={activeFormats.headingLevel > 0}
			title={`Heading H1–H3 (${mod}${modSep}⌥1–3)`}
			class="{toolbarBtnBase} {activeFormats.headingLevel > 0
				? toolbarBtnActive
				: toolbarBtnInactive}"
			onclick={applyHeadingCycle}
		>
			{#if activeFormats.headingLevel > 0}
				<span class="text-xs font-bold tabular-nums">H{activeFormats.headingLevel}</span>
			{:else}
				<Heading2 class="h-4 w-4" aria-hidden="true" />
			{/if}
		</button>
		<button
			type="button"
			aria-label="Checklist"
			aria-pressed={activeFormats.checklist}
			title={`Checklist (${mod}${modSep}⇧9)`}
			class="{toolbarBtnBase} {activeFormats.checklist ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertPrefixFormat('checklist')}
		>
			<CheckSquare class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label={i18n.t('editor.bulletList')}
			aria-pressed={activeFormats.bulletList}
			title={`${i18n.t('editor.bulletList')} (${mod}${modSep}⇧8)`}
			class="{toolbarBtnBase} {activeFormats.bulletList ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertPrefixFormat('bullet')}
		>
			<List class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label={i18n.t('editor.orderedList')}
			aria-pressed={activeFormats.orderedList}
			title={`${i18n.t('editor.orderedList')} (${mod}${modSep}⇧7)`}
			class="{toolbarBtnBase} {activeFormats.orderedList ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertPrefixFormat('ordered')}
		>
			<ListOrdered class="h-4 w-4" aria-hidden="true" />
		</button>

		<span class="mx-1 h-4 w-px shrink-0 bg-[var(--xm-divider)]" aria-hidden="true"></span>

		<!-- Block & Insert Group -->
		<button
			type="button"
			aria-label={i18n.t('editor.codeBlock')}
			title={`${i18n.t('editor.codeBlock')} (${mod}${modSep}⌥C)`}
			class="{toolbarBtnBase} {toolbarBtnInactive}"
			onclick={handleCodeBlock}
		>
			<FileCode2 class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label="Blockquote"
			aria-pressed={activeFormats.quote}
			title="Quote"
			class="{toolbarBtnBase} {activeFormats.quote ? toolbarBtnActive : toolbarBtnInactive}"
			onclick={() => insertPrefixFormat('quote')}
		>
			<Quote class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label={i18n.t('shortcuts.link')}
			title={`${i18n.t('shortcuts.link')} (${mod}${modSep}K)`}
			class="{toolbarBtnBase} {toolbarBtnInactive}"
			onclick={handleSmartLink}
		>
			<Link2 class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label="Insert tag"
			title="Tag (#)"
			class="{toolbarBtnBase} {toolbarBtnInactive}"
			onclick={insertTagTrigger}
		>
			<Hash class="h-4 w-4" aria-hidden="true" />
		</button>
		<button
			type="button"
			aria-label="LaTeX math"
			title="LaTeX Math ($$)"
			class="{toolbarBtnBase} {toolbarBtnInactive}"
			onclick={handleMathBlock}
		>
			<Sigma class="h-4 w-4" aria-hidden="true" />
		</button>

		<span class="mx-1 h-4 w-px shrink-0 bg-[var(--xm-divider)]" aria-hidden="true"></span>

		<!-- Context & Attachment Group -->
		{#if !isCommentMode}
			<button
				type="button"
				aria-label={i18n.t('editor.addLocation')}
				title={i18n.t('editor.addLocation')}
				aria-pressed={locationPickerOpened || Boolean(parsedLocation)}
				class="{toolbarBtnBase} {locationPickerOpened || parsedLocation
					? toolbarBtnActive
					: toolbarBtnInactive}"
				onclick={() => (locationPickerOpened = !locationPickerOpened)}
			>
				<MapPin class="h-4 w-4" aria-hidden="true" />
			</button>
		{/if}
		<button
			type="button"
			aria-label="Attach image or static file"
			title="Attach file"
			class="relative {toolbarBtnBase} {attachedResources.length > 0
				? toolbarBtnActive
				: toolbarBtnInactive}"
			onclick={handlePickAttachment}
		>
			<Paperclip class="h-4 w-4" aria-hidden="true" />
			{#if attachedResources.length > 0}
				<span
					class="absolute top-0.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--xm-accent-btn)] px-1 text-[10px] font-bold text-white tabular-nums"
				>
					{attachedResources.length}
				</span>
			{/if}
		</button>
	</div>
{/snippet}

{#snippet previewPanel()}
	<div
		id="memo-editor-preview-panel"
		role="tabpanel"
		class="min-h-[180px] space-y-3 rounded-2xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] p-4"
	>
		{#if !content.trim() && attachedResources.length === 0}
			<div class="flex min-h-[140px] flex-col items-center justify-center text-center">
				<Eye class="mb-2 h-6 w-6 xm-text-muted" aria-hidden="true" />
				<p class="mt-1 max-w-xs text-xs leading-relaxed xm-text-secondary">
					{i18n.t('editor.emptyPreview')}
				</p>
			</div>
		{:else}
			{#if content.trim()}
				<MemoContent {content} canToggleTask={false} />
			{/if}
			{#if attachedResources.length > 0}
				<AttachmentGrid resources={attachedResources} previewUrls={localPreviewUrls} />
			{/if}
		{/if}
	</div>
{/snippet}

{#if opened}
	<!-- Outer centering wrapper (Desktop macOS centered sheet; Android <768px .xm-kb-editor-sheet stays viewport-locked) -->
	<div class="fixed inset-0 z-[60] md:flex md:items-center md:justify-center md:p-6">
		<div
			class="xm-kb-editor-backdrop fixed inset-0 bg-black/55 backdrop-blur-[6px]"
			aria-hidden="true"
			onclick={requestClose}
		></div>

		<div
			role="dialog"
			aria-modal="true"
			aria-label={i18n.t(
				editingMemo ? 'editor.editMemo' : parentMemoId ? 'editor.addComment' : 'editor.newMemo'
			)}
			class="xm-kb-editor-sheet relative z-[1] flex w-full flex-col overflow-hidden bg-[var(--xm-bg-base)] md:max-h-[min(84dvh,740px)] md:rounded-2xl md:border md:border-[var(--xm-divider)] md:shadow-2xl {editorTab ===
			'split'
				? 'md:max-w-[700px] lg:max-w-[1040px]'
				: 'md:max-w-[700px]'}"
		>
			<!-- Mobile (<768px): Native iOS Top Navigation Bar (Cancel | Title | Primary Save) -->
			<div
				class="flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--xm-divider)] px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1.5 md:hidden"
			>
				<button
					type="button"
					class="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-2.5 text-sm font-medium xm-text-secondary active:bg-[var(--xm-surface-subtle)]"
					onclick={requestClose}
				>
					{i18n.t('common.cancel')}
				</button>

				<div class="flex min-w-0 flex-col items-center">
					<h2 class="truncate text-[15px] font-semibold xm-text-primary">
						{i18n.t(
							editingMemo
								? 'editor.editMemo'
								: parentMemoId
									? 'editor.addComment'
									: 'editor.newMemo'
						)}
					</h2>
				</div>

				<div class="flex items-center gap-1">
					<button
						type="button"
						aria-label={editorTab === 'preview' ? i18n.t('editor.write') : i18n.t('editor.preview')}
						aria-pressed={editorTab === 'preview'}
						class="flex h-11 w-11 items-center justify-center rounded-xl transition-colors {editorTab ===
						'preview'
							? 'bg-[var(--xm-accent-soft)] xm-text-accent'
							: 'xm-text-secondary active:bg-[var(--xm-surface-subtle)]'}"
						onclick={() => (editorTab = editorTab === 'preview' ? 'write' : 'preview')}
					>
						{#if editorTab === 'preview'}
							<PencilLine class="h-4 w-4" aria-hidden="true" />
						{:else}
							<Eye class="h-4 w-4" aria-hidden="true" />
						{/if}
					</button>
					<button
						type="button"
						disabled={saving || uploadingCount > 0}
						class="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[var(--xm-accent-btn)] px-4 text-sm font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-45"
						onclick={handleSubmit}
					>
						{saving ? i18n.t('common.saving') : i18n.t('common.save')}
					</button>
				</div>
			</div>

			<!-- Desktop (md+): Clean macOS Sheet Header + Mode Switcher + Single-Row Toolbar -->
			<div class="hidden shrink-0 space-y-2.5 border-b border-[var(--xm-divider)] px-4 py-3 md:block">
				<div class="flex items-center justify-between gap-3">
					<h2 class="text-sm font-semibold xm-text-primary">
						{i18n.t(
							editingMemo
								? 'editor.editMemo'
								: parentMemoId
									? 'editor.addComment'
									: 'editor.newMemo'
						)}
					</h2>

					<!-- Compact Segmented Mode Switcher: Write | Split (lg+) | Preview -->
					<div
						role="tablist"
						aria-label="Editor view mode"
						class="inline-flex items-center gap-0.5 rounded-xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] p-0.5"
					>
						<button
							type="button"
							role="tab"
							aria-selected={editorTab === 'write'}
							aria-controls="memo-editor-write-panel"
							class="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer {editorTab ===
							'write'
								? 'bg-[var(--xm-bg-base)] xm-text-primary shadow-sm'
								: 'xm-text-secondary hover:text-[var(--xm-text-primary)]'}"
							onclick={() => (editorTab = 'write')}
						>
							<PencilLine class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{i18n.t('editor.write')}</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={editorTab === 'split'}
							aria-controls="memo-editor-write-panel"
							class="hidden h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer lg:inline-flex {editorTab ===
							'split'
								? 'bg-[var(--xm-bg-base)] xm-text-primary shadow-sm'
								: 'xm-text-secondary hover:text-[var(--xm-text-primary)]'}"
							onclick={() => (editorTab = 'split')}
						>
							<Columns2 class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{i18n.t('editor.split')}</span>
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={editorTab === 'preview'}
							aria-controls="memo-editor-preview-panel"
							class="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer {editorTab ===
							'preview'
								? 'bg-[var(--xm-bg-base)] xm-text-primary shadow-sm'
								: 'xm-text-secondary hover:text-[var(--xm-text-primary)]'}"
							onclick={() => (editorTab = 'preview')}
						>
							<Eye class="h-3.5 w-3.5" aria-hidden="true" />
							<span>{i18n.t('editor.preview')}</span>
						</button>
					</div>

					<button
						type="button"
						aria-label={i18n.t('common.close')}
						title={`${i18n.t('common.close')} (Esc)`}
						class="flex h-8 w-8 items-center justify-center rounded-full xm-text-secondary transition-colors hover:bg-[var(--xm-surface-subtle)] hover:text-[var(--xm-text-primary)] cursor-pointer"
						onclick={requestClose}
					>
						<X class="h-4 w-4" aria-hidden="true" />
					</button>
				</div>

				{#if editorTab !== 'preview'}
					{@render formattingToolbar(false)}
				{/if}
			</div>

			<!-- Inline Unsaved-Changes Discard Guard Banner (stays inside dialog z-[60]) -->
			{#if confirmDiscard}
				<div
					role="alertdialog"
					aria-label={i18n.t('editor.discardTitle')}
					class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs"
				>
					<span class="font-semibold text-amber-800 dark:text-amber-200">
						{i18n.t('editor.discardTitle')}
					</span>
					<div class="flex items-center gap-2">
						<button
							type="button"
							class="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--xm-divider)] bg-[var(--xm-bg-base)] px-3 text-xs font-medium xm-text-primary hover:bg-[var(--xm-surface-hover)] cursor-pointer"
							onclick={() => (confirmDiscard = false)}
						>
							{i18n.t('editor.keepEditing')}
						</button>
						<button
							type="button"
							class="inline-flex min-h-[36px] items-center rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer"
							onclick={confirmDiscardAndClose}
						>
							{i18n.t('editor.discardConfirm')}
						</button>
					</div>
				</div>
			{/if}

			<!-- Scrollable Composer Body -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-3"
				onkeydown={handleEditorKeydown}
				ondragover={(e) => {
					e.preventDefault();
					dragActive = true;
				}}
				ondragleave={() => (dragActive = false)}
				ondrop={handleDrop}
			>
				<input
					bind:this={fileInputEl}
					type="file"
					multiple
					class="hidden"
					onchange={handleFileInputChange}
				/>

				{#if dragActive}
					<div
						class="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--xm-accent)] bg-[var(--xm-accent-soft)] px-4 py-6 text-sm font-semibold xm-text-accent"
					>
						<UploadCloud class="h-5 w-5" aria-hidden="true" />
						<span>{i18n.t('editor.dropFiles')}</span>
					</div>
				{/if}

				{#if editorTab === 'preview'}
					{@render previewPanel()}
				{:else}
					<div
						id="memo-editor-write-panel"
						role="tabpanel"
						class="flex min-h-0 flex-1 flex-col gap-3 {editorTab === 'split'
							? 'lg:grid lg:grid-cols-2 lg:gap-4'
							: ''}"
					>
						<div class="flex min-h-0 flex-1 flex-col gap-2.5">
							<div class="flex min-h-0 flex-1 flex-col">
								<label for="memo-editor-textarea" class="sr-only">Memo Markdown content</label>
								<textarea
									id="memo-editor-textarea"
									bind:this={textareaEl}
									bind:value={content}
									rows="8"
									oninput={handleTextareaInput}
									onselect={syncSelection}
									onclick={syncSelection}
									onkeyup={syncSelection}
									onpaste={handlePaste}
									placeholder={i18n.t('editor.placeholder')}
									class="min-h-[180px] w-full flex-1 resize-none border-0 bg-transparent p-0 text-[16px] leading-relaxed xm-text-primary placeholder:text-[var(--xm-text-muted)] focus:outline-none md:min-h-[240px] md:rounded-xl md:border md:border-[var(--xm-divider)] md:bg-[var(--xm-surface-subtle)] md:p-3.5 md:text-[14px] md:focus:border-[var(--xm-accent)]"
								></textarea>
								<div
									class="mt-1.5 flex items-center justify-between px-0.5 text-[11px] xm-text-muted tabular-nums"
								>
									<span class="truncate">{i18n.t('editor.hint')}</span>
									<span class="shrink-0">{i18n.t('editor.chars', { count: charCount })}</span>
								</div>
							</div>

							<!-- Live #tag autocomplete -->
							{#if tagSuggestions.length > 0}
								<div class="flex flex-wrap gap-1.5" role="group" aria-label="Tag suggestions">
									{#each tagSuggestions as suggestion (suggestion.name)}
										<button
											type="button"
											class="min-h-[36px] rounded-full border border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] px-3 py-1 text-xs font-semibold xm-text-accent cursor-pointer"
											onclick={() => applyTagSuggestion(suggestion.name)}
										>
											#{suggestion.name}
										</button>
									{/each}
								</div>
							{/if}

							{#if uploadValidationError}
								<div
									role="alert"
									class="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300"
								>
									<span>{uploadValidationError}</span>
									<button
										type="button"
										aria-label={i18n.t('common.close')}
										class="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full hover:bg-rose-500/15"
										onclick={() => (uploadValidationError = null)}
									>
										<X class="h-4 w-4" aria-hidden="true" />
									</button>
								</div>
							{/if}

							<AttachmentPreviewStrip
								resources={attachedResources}
								previewUrls={localPreviewUrls}
								{uploadingCount}
								{activeUploads}
								onRemove={handleRemoveAttachment}
							/>

							<!-- Attached Location Pill -->
							{#if !isCommentMode && parsedLocation && !locationPickerOpened}
								<div
									class="flex items-center justify-between gap-2 rounded-xl border border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] pr-1 pl-3 py-1 text-xs"
								>
									<button
										type="button"
										class="flex min-h-[36px] min-w-0 flex-1 items-center gap-1.5 text-left font-medium xm-text-accent cursor-pointer"
										onclick={() => (locationPickerOpened = true)}
									>
										<MapPin class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
										<span class="truncate">{parsedLocation.placeholder}</span>
									</button>
									<button
										type="button"
										aria-label={i18n.t('editor.removeLocation')}
										class="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full xm-text-accent hover:bg-[var(--xm-accent)]/15"
										onclick={clearLocation}
									>
										<X class="h-4 w-4" aria-hidden="true" />
									</button>
								</div>
							{/if}

							<!-- Collapsible Official Memos Location Picker -->
							{#if !isCommentMode && locationPickerOpened}
								<div
									class="space-y-2.5 rounded-2xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] p-3"
								>
									<div class="flex items-center justify-between gap-2">
										<span class="flex items-center gap-1.5 text-xs font-semibold xm-text-primary">
											<MapPin class="h-3.5 w-3.5 xm-text-accent" aria-hidden="true" />
											{i18n.t('editor.addLocation')}
										</span>
										<div class="flex items-center gap-1.5">
											<button
												type="button"
												disabled={locatingGps}
												class="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--xm-accent-soft)] px-2.5 text-[11px] font-semibold xm-text-accent disabled:opacity-50"
												onclick={detectCurrentLocation}
											>
												<LocateFixed class="h-3 w-3" aria-hidden="true" />
												<span>{i18n.t('map.useGps')}</span>
											</button>
											{#if parsedLocation || locationLabel}
												<button
													type="button"
													class="inline-flex h-8 items-center rounded-full px-2 text-[11px] font-medium xm-text-danger hover:bg-[var(--xm-danger-soft)]"
													onclick={clearLocation}
												>
													{i18n.t('editor.removeLocation')}
												</button>
											{/if}
										</div>
									</div>

									<div class="h-40 w-full">
										{#await import('#lib/components/map/OsmMapCanvas.svelte') then { default: OsmMapCanvas }}
											<OsmMapCanvas
												pickerMode
												compact
												droppedPin={parsedLocation}
												onDropPin={(lat, lng) => {
													locationLat = lat.toFixed(6);
													locationLng = lng.toFixed(6);
													if (autoFilledLocationLabel || isCoordinateOnlyLabel(locationLabel)) {
														locationLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
													}
													void resolveLocationLabel(lat, lng);
												}}
											/>
										{/await}
									</div>

									<input
										type="text"
										bind:value={locationLabel}
										oninput={() => (autoFilledLocationLabel = false)}
										placeholder={resolvingPlace
											? i18n.t('map.resolvingPlace')
											: i18n.t('editor.locationPlaceholder')}
										class="xm-input !py-1.5 !text-xs"
									/>

									<div class="grid grid-cols-2 gap-2">
										<input
											type="number"
											step="any"
											min="-90"
											max="90"
											bind:value={locationLat}
											placeholder="Latitude (-90..90)"
											class="xm-input !py-1.5 !text-xs tabular-nums"
										/>
										<input
											type="number"
											step="any"
											min="-180"
											max="180"
											bind:value={locationLng}
											placeholder="Longitude (-180..180)"
											class="xm-input !py-1.5 !text-xs tabular-nums"
										/>
									</div>
								</div>
							{/if}
						</div>

						<!-- Desktop Split View Live Preview Pane -->
						{#if editorTab === 'split'}
							<div class="hidden min-h-0 overflow-y-auto lg:block">
								{@render previewPanel()}
							</div>
						{/if}
					</div>
				{/if}

				<!-- Collapsible Custom Timestamp Editor (toggled from compact footer pill) -->
				{#if !isCommentMode && timestampEditorOpen}
					<div
						class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] px-3 py-2 text-xs"
					>
						<div class="flex items-center gap-1.5 xm-text-secondary">
							<Clock class="h-3.5 w-3.5 shrink-0 xm-text-muted" aria-hidden="true" />
							<label for="memo-custom-ts" class="font-medium">
								{i18n.t('editor.customTimestamp')}
							</label>
							{#if customTimestampKind === 'past'}
								<span
									class="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
								>
									{i18n.t('editor.timestampPast')}
								</span>
							{:else if customTimestampKind === 'future'}
								<span
									class="rounded-full bg-[var(--xm-accent-soft)] px-2 py-0.5 text-[10px] font-semibold xm-text-accent"
								>
									{i18n.t('editor.timestampFuture')}
								</span>
							{/if}
						</div>
						<div class="flex flex-wrap items-center gap-1.5">
							<input
								id="memo-custom-ts"
								type="datetime-local"
								bind:value={customDateStr}
								oninput={() => (useCustomTimestamp = Boolean(customDateStr))}
								class="xm-input !w-auto !py-1.5 !text-xs tabular-nums"
							/>
							<button
								type="button"
								title={editingMemo ? i18n.t('editor.setNow') : i18n.t('editor.resetToNow')}
								class="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--xm-divider)] bg-[var(--xm-bg-base)] px-2.5 text-[11px] font-medium xm-text-secondary hover:bg-[var(--xm-surface-hover)] hover:text-[var(--xm-text-primary)] cursor-pointer"
								onclick={() => {
									if (editingMemo) {
										customDateStr = formatCurrentLocalDateTimeInput();
										useCustomTimestamp = true;
									} else {
										customDateStr = '';
										useCustomTimestamp = false;
										timestampEditorOpen = false;
									}
								}}
							>
								<RotateCcw class="h-3 w-3" aria-hidden="true" />
								<span>{editingMemo ? i18n.t('editor.setNow') : i18n.t('editor.resetToNow')}</span>
							</button>
						</div>
					</div>
				{/if}
			</div>

			<!-- Mobile (<768px): Compact Metadata Strip + Sticky Keyboard Accessory Toolbar -->
			<div
				class="shrink-0 border-t border-[var(--xm-divider)] bg-[var(--xm-bg-base)] md:hidden {keyboardState.open
					? 'pb-1'
					: 'pb-[max(0.5rem,env(safe-area-inset-bottom))]'}"
			>
				{#if !isCommentMode}
					<div
						class="flex items-center justify-between gap-2 border-b border-[var(--xm-divider)] px-3 py-1.5"
					>
						<div
							class="inline-flex items-center gap-0.5 rounded-full border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] p-0.5"
							role="radiogroup"
							aria-label="Visibility"
						>
							{#each ['PRIVATE', 'PROTECTED', 'PUBLIC'] as vis (vis)}
								<button
									type="button"
									role="radio"
									aria-checked={visibility === vis}
									class="rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors {visibility ===
									vis
										? 'bg-[var(--xm-bg-base)] xm-text-primary shadow-xs'
										: 'xm-text-secondary'}"
									onclick={() => (visibility = vis as MemoVisibility)}
								>
									{i18n.t(
										vis === 'PRIVATE'
											? 'visibility.private'
											: vis === 'PROTECTED'
												? 'visibility.protected'
												: 'visibility.public'
									)}
								</button>
							{/each}
						</div>

						<button
							type="button"
							aria-expanded={timestampEditorOpen}
							class="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] px-2.5 text-[11px] font-medium {useCustomTimestamp
								? 'border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] xm-text-accent'
								: 'xm-text-secondary'}"
							onclick={() => {
								if (!useCustomTimestamp && !customDateStr) {
									customDateStr = formatCurrentLocalDateTimeInput();
									useCustomTimestamp = true;
								}
								timestampEditorOpen = !timestampEditorOpen;
							}}
						>
							<Clock class="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{customTimestampKind === 'past'
									? i18n.t('editor.timestampPast')
									: customTimestampKind === 'future'
										? i18n.t('editor.timestampFuture')
										: i18n.t('editor.timestampAuto')}
							</span>
						</button>
					</div>
				{/if}

				{#if editorTab !== 'preview'}
					{@render formattingToolbar(true)}
				{/if}
			</div>

			<!-- Desktop (md+): Compact Single-Row macOS Footer (Metadata Left | Cancel & Save Right) -->
			<div
				class="hidden shrink-0 items-center justify-between gap-3 border-t border-[var(--xm-divider)] px-4 py-2.5 md:flex"
			>
				<div class="flex min-w-0 items-center gap-2">
					{#if !isCommentMode}
						<div
							class="inline-flex items-center gap-0.5 rounded-full border border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] p-0.5"
							role="radiogroup"
							aria-label="Visibility"
						>
							{#each ['PRIVATE', 'PROTECTED', 'PUBLIC'] as vis (vis)}
								<button
									type="button"
									role="radio"
									aria-checked={visibility === vis}
									class="rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {visibility ===
									vis
										? 'bg-[var(--xm-bg-base)] xm-text-primary shadow-xs'
										: 'xm-text-secondary hover:text-[var(--xm-text-primary)]'}"
									onclick={() => (visibility = vis as MemoVisibility)}
								>
									{i18n.t(
										vis === 'PRIVATE'
											? 'visibility.private'
											: vis === 'PROTECTED'
												? 'visibility.protected'
												: 'visibility.public'
									)}
								</button>
							{/each}
						</div>

						<button
							type="button"
							aria-expanded={timestampEditorOpen}
							title={i18n.t('editor.customTimestamp')}
							class="inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors cursor-pointer {useCustomTimestamp ||
							timestampEditorOpen
								? 'border-[var(--xm-accent-border)] bg-[var(--xm-accent-soft)] xm-text-accent'
								: 'border-[var(--xm-divider)] bg-[var(--xm-surface-subtle)] xm-text-secondary hover:bg-[var(--xm-surface-hover)]'}"
							onclick={() => {
								if (!useCustomTimestamp && !customDateStr) {
									customDateStr = formatCurrentLocalDateTimeInput();
									useCustomTimestamp = true;
								}
								timestampEditorOpen = !timestampEditorOpen;
							}}
						>
							<Clock class="h-3.5 w-3.5" aria-hidden="true" />
							<span>
								{customTimestampKind === 'past'
									? i18n.t('editor.timestampPast')
									: customTimestampKind === 'future'
										? i18n.t('editor.timestampFuture')
										: i18n.t('editor.timestampAuto')}
							</span>
						</button>
					{/if}
				</div>

				<div class="flex shrink-0 items-center gap-2">
					<button
						type="button"
						class="inline-flex h-9 items-center justify-center rounded-xl border border-[var(--xm-divider)] px-3.5 text-xs font-semibold xm-text-secondary transition-colors hover:bg-[var(--xm-surface-subtle)] hover:text-[var(--xm-text-primary)] cursor-pointer"
						onclick={requestClose}
					>
						{i18n.t('common.cancel')}
					</button>
					<button
						type="button"
						disabled={saving || uploadingCount > 0}
						title={`${i18n.t('editor.saveMemo')} (${mod}${modSep}↵)`}
						class="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[var(--xm-accent-btn)] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[var(--xm-accent-btn-hover)] active:scale-[0.99] disabled:opacity-45 cursor-pointer"
						onclick={handleSubmit}
					>
						<span>
							{saving
								? i18n.t('common.saving')
								: uploadingCount > 0
									? i18n.t('editor.uploading', { count: uploadingCount })
									: editingMemo
										? i18n.t('editor.updateMemo')
										: parentMemoId
											? i18n.t('editor.postComment')
											: i18n.t('editor.saveMemo')}
						</span>
						<span class="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-medium" aria-hidden="true">
							{mod}{modSep}↵
						</span>
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
