export const MESSAGE_TYPES = Object.freeze({
  SCAN_MEDIA: 'SCAN_MEDIA',
  EXPORT_MEDIA: 'EXPORT_MEDIA',
  EXPORT_STATUS: 'EXPORT_STATUS',
  RETRY_FAILED: 'RETRY_FAILED',
});

export const MEDIA_TYPES = Object.freeze({
  IMAGE: 'image',
  VIDEO: 'video',
});

export const MEDIA_ROLES = Object.freeze({
  REVIEW_PHOTO: 'review_photo',
  REVIEW_VIDEO: 'review_video',
});

export const STORAGE_KEYS = Object.freeze({
  EXPORT_SETTINGS: 'exportSettings',
  ACTIVE_BATCH: 'activeDownloadBatch',
});

export const DOWNLOAD_STATES = Object.freeze({
  QUEUED: 'queued',
  IN_PROGRESS: 'in_progress',
  COMPLETE: 'complete',
  INTERRUPTED: 'interrupted',
});

export const ERROR_CODES = Object.freeze({
  UNSUPPORTED_TAB: 'UNSUPPORTED_TAB',
  INJECT_FAILED: 'INJECT_FAILED',
  SCAN_FAILED: 'SCAN_FAILED',
  NO_RESPONSE: 'NO_RESPONSE',
  INVALID_URL: 'INVALID_URL',
  STREAM_UNSUPPORTED: 'STREAM_UNSUPPORTED',
});

export const DEFAULT_EXPORT_FOLDER = 'review-media';
export const DEFAULT_CONCURRENCY = 3;
export const DEFAULT_THROTTLE_MS = 200;
export const ASK_SAVE_WARNING_THRESHOLD = 15;
