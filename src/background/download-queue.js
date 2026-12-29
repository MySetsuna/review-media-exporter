import {
  DEFAULT_CONCURRENCY,
  DEFAULT_EXPORT_FOLDER,
  DEFAULT_THROTTLE_MS,
  DOWNLOAD_STATES,
  ERROR_CODES,
} from '../shared/constants.js';
import { buildArchiveFilename, isHlsStreamUrl } from '../shared/media-utils.js';

/**
 * Sleep helper for throttling download initiation.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * Create a fresh batch state record suitable for persistence in chrome.storage.session.
 * @param {{
 *   batchId: string,
 *   site?: string,
 *   productId?: string | null,
 *   host?: string,
 *   folderPrefix?: string,
 *   items: Array<Record<string, any>>
 * }} params
 */
export function createBatchState({
  batchId,
  site = 'generic',
  productId = null,
  host = '',
  folderPrefix = DEFAULT_EXPORT_FOLDER,
  items = [],
}) {
  const entries = items.map((item, index) => ({
    index,
    url: item?.url || '',
    type: item?.type === 'video' ? 'video' : 'image',
    rating: typeof item?.rating === 'number' ? item.rating : null,
    productId: item?.productId || productId || null,
    site,
    host,
    filename: item?.url
      ? buildArchiveFilename({
          folderPrefix,
          site,
          productId: item?.productId || productId || '',
          host,
          rating: item?.rating ?? null,
          type: item?.type === 'video' ? 'video' : 'image',
          url: item.url,
          index,
        })
      : '',
    downloadId: null,
    state: DOWNLOAD_STATES.QUEUED,
    error: null,
    errorCode: null,
  }));

  return {
    batchId,
    createdAt: Date.now(),
    site,
    productId,
    host,
    entries,
  };
}

/**
 * Compute aggregate counts and failed items list from a batch state.
 * @param {{ batchId: string, entries: Array<Record<string, any>> } | null} batch
 */
export function summarizeBatch(batch) {
  if (!batch || !Array.isArray(batch.entries)) {
    return {
      batchId: null,
      total: 0,
      queued: 0,
      inProgress: 0,
      completed: 0,
      failed: 0,
      finished: true,
      failedEntries: [],
      errorCounts: {},
    };
  }

  let queued = 0;
  let inProgress = 0;
  let completed = 0;
  let failed = 0;
  const failedEntries = [];
  const errorCounts = {};

  for (const entry of batch.entries) {
    if (entry.state === DOWNLOAD_STATES.COMPLETE) {
      completed += 1;
    } else if (entry.state === DOWNLOAD_STATES.INTERRUPTED) {
      failed += 1;
      failedEntries.push({
        url: entry.url,
        type: entry.type,
        rating: entry.rating,
        productId: entry.productId,
        filename: entry.filename,
        error: entry.error || 'UNKNOWN',
        errorCode: entry.errorCode || null,
      });
      const key = entry.error || entry.errorCode || 'UNKNOWN';
      errorCounts[key] = (errorCounts[key] || 0) + 1;
    } else if (entry.state === DOWNLOAD_STATES.IN_PROGRESS) {
      inProgress += 1;
    } else {
      queued += 1;
    }
  }

  const total = batch.entries.length;
  return {
    batchId: batch.batchId,
    total,
    queued,
    inProgress,
    completed,
    failed,
    finished: queued === 0 && inProgress === 0,
    failedEntries,
    errorCounts,
  };
}

/**
 * Apply a chrome.downloads.onChanged delta to a batch state record (pure).
 * @param {{ batchId: string, entries: Array<Record<string, any>> }} batch
 * @param {{ id: number, state?: { current?: string }, error?: { current?: string } }} delta
 * @returns {boolean} true if the batch was modified
 */
export function applyDownloadDelta(batch, delta) {
  if (!batch || !Array.isArray(batch.entries) || typeof delta?.id !== 'number') {
    return false;
  }
  const entry = batch.entries.find((item) => item.downloadId === delta.id);
  if (!entry) return false;

  let changed = false;
  const nextState = delta.state?.current;
  if (nextState === 'complete' && entry.state !== DOWNLOAD_STATES.COMPLETE) {
    entry.state = DOWNLOAD_STATES.COMPLETE;
    entry.error = null;
    changed = true;
  } else if (nextState === 'interrupted' && entry.state !== DOWNLOAD_STATES.INTERRUPTED) {
    entry.state = DOWNLOAD_STATES.INTERRUPTED;
    entry.error = delta.error?.current || 'INTERRUPTED';
    changed = true;
  } else if (nextState === 'in_progress' && entry.state !== DOWNLOAD_STATES.IN_PROGRESS) {
    entry.state = DOWNLOAD_STATES.IN_PROGRESS;
    changed = true;
  }

  if (delta.error?.current && entry.error !== delta.error.current) {
    entry.error = delta.error.current;
    changed = true;
  }

  return changed;
}

/**
 * Execute a batch download queue with bounded concurrency and throttle spacing.
 * @param {object} params
 * @param {{ batchId: string, entries: Array<Record<string, any>> }} params.batch
 * @param {(options: { url: string, filename: string, conflictAction: string, saveAs: boolean }) => Promise<number>} params.startDownload
 * @param {(batch: any) => Promise<void>} [params.onProgress]
 * @param {number} [params.concurrency]
 * @param {number} [params.throttleMs]
 */
export async function runDownloadQueue({
  batch,
  startDownload,
  onProgress,
  concurrency = DEFAULT_CONCURRENCY,
  throttleMs = DEFAULT_THROTTLE_MS,
}) {
  const limit = Math.max(1, Number(concurrency) || DEFAULT_CONCURRENCY);
  let cursor = 0;

  async function worker() {
    while (cursor < batch.entries.length) {
      const idx = cursor;
      cursor += 1;
      const entry = batch.entries[idx];

      if (!entry.url) {
        entry.state = DOWNLOAD_STATES.INTERRUPTED;
        entry.error = 'Missing media URL';
        entry.errorCode = ERROR_CODES.INVALID_URL;
        if (onProgress) await onProgress(batch);
        continue;
      }

      if (isHlsStreamUrl(entry.url)) {
        entry.state = DOWNLOAD_STATES.INTERRUPTED;
        entry.error = 'HLS stream (.m3u8) cannot be downloaded directly';
        entry.errorCode = ERROR_CODES.STREAM_UNSUPPORTED;
        if (onProgress) await onProgress(batch);
        continue;
      }

      entry.state = DOWNLOAD_STATES.IN_PROGRESS;
      try {
        const downloadId = await startDownload({
          url: entry.url,
          filename: entry.filename,
          conflictAction: 'uniquify',
          saveAs: false,
        });
        entry.downloadId = downloadId;
      } catch (error) {
        entry.state = DOWNLOAD_STATES.INTERRUPTED;
        entry.error = error instanceof Error ? error.message : String(error);
      }

      if (onProgress) await onProgress(batch);
      if (throttleMs > 0 && cursor < batch.entries.length) {
        await delay(throttleMs);
      }
    }
  }

  const workerCount = Math.min(limit, batch.entries.length);
  const workers = [];
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return summarizeBatch(batch);
}
