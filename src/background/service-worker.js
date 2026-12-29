import {
  DEFAULT_CONCURRENCY,
  DEFAULT_EXPORT_FOLDER,
  DEFAULT_THROTTLE_MS,
  MESSAGE_TYPES,
  STORAGE_KEYS,
} from '../shared/constants.js';
import {
  applyDownloadDelta,
  createBatchState,
  runDownloadQueue,
  summarizeBatch,
} from './download-queue.js';

// Serialize storage.session mutations so concurrent download deltas never overwrite each other.
let stateLock = Promise.resolve();

function withStateLock(fn) {
  const next = stateLock.then(fn, fn);
  stateLock = next.catch(() => {});
  return next;
}

async function readBatch() {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.ACTIVE_BATCH);
  return stored?.[STORAGE_KEYS.ACTIVE_BATCH] || null;
}

async function writeBatch(batch) {
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_BATCH]: batch });
}

// Register top-level listener synchronously so MV3 Service Worker wakes up on every change.
chrome.downloads.onChanged.addListener((delta) => {
  withStateLock(async () => {
    const batch = await readBatch();
    if (!batch) return;
    const changed = applyDownloadDelta(batch, delta);
    if (changed) {
      await writeBatch(batch);
    }
  });
});

async function startBatchExport(payload = {}) {
  const {
    items = [],
    site = 'generic',
    productId = null,
    host = '',
    folderPrefix = DEFAULT_EXPORT_FOLDER,
  } = payload;

  const batchId = `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const batch = createBatchState({
    batchId,
    site,
    productId,
    host,
    folderPrefix,
    items,
  });

  await withStateLock(() => writeBatch(batch));

  // Run the throttled queue asynchronously so popup stays responsive and polls EXPORT_STATUS.
  runDownloadQueue({
    batch,
    concurrency: DEFAULT_CONCURRENCY,
    throttleMs: DEFAULT_THROTTLE_MS,
    startDownload: (options) => chrome.downloads.download(options),
    onProgress: (updatedBatch) =>
      withStateLock(async () => {
        const latest = await readBatch();
        if (!latest || latest.batchId !== updatedBatch.batchId) {
          return;
        }
        // Merge forward only so onChanged COMPLETE/INTERRUPTED states are never overwritten.
        for (let i = 0; i < latest.entries.length; i += 1) {
          const src = updatedBatch.entries[i];
          const dst = latest.entries[i];
          if (!src || !dst) continue;
          if (src.downloadId !== null && dst.downloadId === null) {
            dst.downloadId = src.downloadId;
          }
          if (dst.state === 'queued' && src.state !== 'queued') {
            dst.state = src.state;
            dst.error = src.error;
            dst.errorCode = src.errorCode;
          } else if (dst.state === 'in_progress' && src.state === 'interrupted') {
            dst.state = src.state;
            dst.error = src.error;
            dst.errorCode = src.errorCode;
          }
        }
        await writeBatch(latest);
      }),
  }).catch((error) => {
    console.error('[service-worker] download queue error:', error);
  });

  return {
    ok: true,
    ...summarizeBatch(batch),
  };
}

async function retryFailedDownloads() {
  const current = await withStateLock(() => readBatch());
  const summary = summarizeBatch(current);
  if (summary.failedEntries.length === 0) {
    return { ok: true, ...summary };
  }

  return startBatchExport({
    items: summary.failedEntries,
    site: current?.site || 'generic',
    productId: current?.productId || null,
    host: current?.host || '',
    folderPrefix: DEFAULT_EXPORT_FOLDER,
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === MESSAGE_TYPES.EXPORT_MEDIA) {
    startBatchExport(message.payload)
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      );
    return true;
  }

  if (message?.type === MESSAGE_TYPES.EXPORT_STATUS) {
    withStateLock(() => readBatch())
      .then((batch) => sendResponse({ ok: true, ...summarizeBatch(batch) }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      );
    return true;
  }

  if (message?.type === MESSAGE_TYPES.RETRY_FAILED) {
    retryFailedDownloads()
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      );
    return true;
  }

  return false;
});
