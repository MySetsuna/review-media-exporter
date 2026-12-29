import {
  ASK_SAVE_WARNING_THRESHOLD,
  MESSAGE_TYPES,
  STORAGE_KEYS,
} from '../shared/constants.js';
import { sanitizeFilenameSegment } from '../shared/media-utils.js';
import { classifyMessagingError, sendToBackground, sendToTab } from '../shared/messaging.js';

const scanBtn = document.getElementById('scanBtn');
const exportBtn = document.getElementById('exportBtn');
const includeImagesEl = document.getElementById('includeImages');
const includeVideosEl = document.getElementById('includeVideos');
const starFilterEl = document.getElementById('starFilter');
const statusText = document.getElementById('statusText');
const adapterBadge = document.getElementById('adapterBadge');
const progressTrack = document.getElementById('progressTrack');
const progressFill = document.getElementById('progressFill');
const askSaveHint = document.getElementById('askSaveHint');
const recoveryActions = document.getElementById('recoveryActions');
const retryFailedBtn = document.getElementById('retryFailedBtn');
const copyFailedBtn = document.getElementById('copyFailedBtn');
const selectionBar = document.getElementById('selectionBar');
const selectionCount = document.getElementById('selectionCount');
const selectAllBtn = document.getElementById('selectAllBtn');
const clearSelectionBtn = document.getElementById('clearSelectionBtn');
const mediaGrid = document.getElementById('mediaGrid');
const copyDiagBtn = document.getElementById('copyDiagBtn');

let scannedItems = [];
let selectedIds = new Set();
let currentAdapter = 'generic';
let currentProductId = null;
let currentPageHost = 'review-media';
let lastDiagnostics = null;
let lastBatchSummary = null;
let statusPollTimer = null;

function t(key, substitutions = []) {
  const msg = chrome.i18n?.getMessage?.(key, substitutions);
  return msg || key;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const translated = t(key);
    if (translated && translated !== key) {
      el.textContent = translated;
    }
  });
}

function setStatus(text) {
  statusText.textContent = text;
}

function matchesStarFilter(item, mode) {
  if (mode === 'all') return true;
  if (typeof item.rating !== 'number') return false;
  if (mode === 'low') return item.rating >= 1 && item.rating <= 3;
  if (mode === 'high') return item.rating >= 4 && item.rating <= 5;
  return true;
}

function getVisibleItems() {
  const mode = starFilterEl.value;
  return scannedItems.filter((item) => {
    if (item.type === 'image' && !includeImagesEl.checked) return false;
    if (item.type === 'video' && !includeVideosEl.checked) return false;
    return matchesStarFilter(item, mode);
  });
}

function getSelectedDownloadableItems() {
  return getVisibleItems().filter((item) => selectedIds.has(item.id) && !item.streamOnly);
}

function updateSelectionUi() {
  const visible = getVisibleItems();
  const downloadableSelected = getSelectedDownloadableItems();

  if (visible.length === 0) {
    selectionBar.classList.add('hidden');
  } else {
    selectionBar.classList.remove('hidden');
    selectionCount.textContent = `${downloadableSelected.length} / ${visible.length}`;
  }

  if (downloadableSelected.length > 0) {
    exportBtn.disabled = false;
    exportBtn.textContent = t('downloadBtn', [String(downloadableSelected.length)]);
  } else {
    exportBtn.disabled = true;
    exportBtn.textContent = t('downloadIdleBtn');
  }

  if (downloadableSelected.length >= ASK_SAVE_WARNING_THRESHOLD) {
    askSaveHint.classList.remove('hidden');
  } else {
    askSaveHint.classList.add('hidden');
  }
}

function renderMediaGrid() {
  mediaGrid.innerHTML = '';
  const visible = getVisibleItems();
  if (visible.length === 0) {
    updateSelectionUi();
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of visible) {
    const card = document.createElement('div');
    const isSelected = selectedIds.has(item.id) && !item.streamOnly;
    card.className = 'media-card';
    if (isSelected) card.classList.add('selected');
    if (item.streamOnly) {
      card.classList.add('stream-only');
      card.title = t('streamOnlyTooltip');
    } else {
      card.title = item.url;
    }

    const previewSrc = item.thumbnailUrl || (item.type === 'image' ? item.url : '');
    if (previewSrc) {
      const img = document.createElement('img');
      img.className = 'media-thumb';
      img.src = previewSrc;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.alt = item.alt || '';
      img.addEventListener('error', () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'media-placeholder';
        placeholder.textContent = item.type === 'video' ? t('videoTag') : t('photoTag');
        img.replaceWith(placeholder);
      });
      card.appendChild(img);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'media-placeholder';
      placeholder.textContent = item.type === 'video' ? t('videoTag') : t('photoTag');
      card.appendChild(placeholder);
    }

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'card-check';
    check.checked = isSelected;
    check.disabled = Boolean(item.streamOnly);

    const toggle = () => {
      if (item.streamOnly) return;
      if (selectedIds.has(item.id)) {
        selectedIds.delete(item.id);
        check.checked = false;
        card.classList.remove('selected');
      } else {
        selectedIds.add(item.id);
        check.checked = true;
        card.classList.add('selected');
      }
      updateSelectionUi();
    };

    check.addEventListener('click', (event) => {
      event.stopPropagation();
      toggle();
    });
    card.addEventListener('click', toggle);
    card.appendChild(check);

    const badgeRow = document.createElement('div');
    badgeRow.className = 'card-badge-row';

    const typeTag = document.createElement('span');
    typeTag.className = item.streamOnly ? 'card-tag card-tag-stream' : 'card-tag';
    typeTag.textContent = item.streamOnly
      ? t('streamOnlyTag')
      : item.type === 'video'
        ? t('videoTag')
        : t('photoTag');
    badgeRow.appendChild(typeTag);

    if (typeof item.rating === 'number' && item.rating >= 1 && item.rating <= 5) {
      const starTag = document.createElement('span');
      starTag.className = 'card-tag';
      starTag.textContent = `${item.rating}★`;
      badgeRow.appendChild(starTag);
    }

    card.appendChild(badgeRow);
    fragment.appendChild(card);
  }

  mediaGrid.appendChild(fragment);
  updateSelectionUi();
}

async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEYS.EXPORT_SETTINGS);
    const settings = stored?.[STORAGE_KEYS.EXPORT_SETTINGS];
    if (!settings) return;
    if (typeof settings.includeImages === 'boolean') includeImagesEl.checked = settings.includeImages;
    if (typeof settings.includeVideos === 'boolean') includeVideosEl.checked = settings.includeVideos;
    if (settings.starFilter === 'all' || settings.starFilter === 'low' || settings.starFilter === 'high') {
      starFilterEl.value = settings.starFilter;
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
}

async function saveSettings() {
  try {
    await chrome.storage.local.set({
      [STORAGE_KEYS.EXPORT_SETTINGS]: {
        includeImages: includeImagesEl.checked,
        includeVideos: includeVideosEl.checked,
        starFilter: starFilterEl.value,
      },
    });
  } catch {
    // Ignore storage write errors.
  }
}

function stopStatusPolling() {
  if (statusPollTimer) {
    clearInterval(statusPollTimer);
    statusPollTimer = null;
  }
}

function renderBatchSummary(summary) {
  if (!summary || summary.total === 0) {
    progressTrack.classList.add('hidden');
    recoveryActions.classList.add('hidden');
    return;
  }

  lastBatchSummary = summary;
  const doneOrFailed = summary.completed + summary.failed;
  const pct = Math.min(100, Math.round((doneOrFailed / summary.total) * 100));
  progressTrack.classList.remove('hidden');
  progressFill.style.width = `${pct}%`;

  const active = summary.queued + summary.inProgress;
  if (summary.finished) {
    setStatus(t('statusComplete', [String(summary.completed), String(summary.failed)]));
    stopStatusPolling();
  } else {
    setStatus(
      t('statusProgress', [
        String(summary.completed),
        String(summary.total),
        String(summary.failed),
        String(active),
      ])
    );
  }

  if (summary.failed > 0) {
    recoveryActions.classList.remove('hidden');
    retryFailedBtn.textContent = t('retryFailed', [String(summary.failed)]);
  } else {
    recoveryActions.classList.add('hidden');
  }
}

async function pollExportStatus() {
  try {
    const response = await sendToBackground(MESSAGE_TYPES.EXPORT_STATUS);
    if (response?.ok) {
      renderBatchSummary(response);
    }
  } catch {
    stopStatusPolling();
  }
}

function startStatusPolling() {
  stopStatusPolling();
  statusPollTimer = setInterval(pollExportStatus, 600);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function scanTabWithFallback(tabId, options) {
  try {
    return await sendToTab(tabId, MESSAGE_TYPES.SCAN_MEDIA, { options });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-bundle.js'],
    });
    return sendToTab(tabId, MESSAGE_TYPES.SCAN_MEDIA, { options });
  }
}

scanBtn.addEventListener('click', async () => {
  scanBtn.disabled = true;
  scanBtn.textContent = t('scanningBtn');
  exportBtn.disabled = true;
  setStatus(t('statusScanning'));

  try {
    const tab = await getActiveTab();
    if (!tab?.id || !tab.url?.startsWith('http')) {
      setStatus(t('statusUnsupportedTab'));
      return;
    }

    currentPageHost = sanitizeFilenameSegment(new URL(tab.url).hostname, 'review-media');
    const response = await scanTabWithFallback(tab.id, {
      includeImages: true,
      includeVideos: true,
    });

    if (!response?.ok) {
      setStatus(t('statusScanError', [response?.error || 'unknown']));
      return;
    }

    scannedItems = response.items || [];
    currentAdapter = response.adapter || 'generic';
    currentProductId = response.productId || null;
    lastDiagnostics = response.diagnostics || null;
    adapterBadge.textContent = currentAdapter;

    selectedIds = new Set(
      scannedItems.filter((item) => !item.streamOnly).map((item) => item.id)
    );

    renderMediaGrid();

    if (scannedItems.length === 0) {
      setStatus(t('statusNoMedia'));
    } else {
      setStatus(t('statusFound', [String(scannedItems.length), String(getSelectedDownloadableItems().length)]));
    }
  } catch (error) {
    const code = classifyMessagingError(error);
    lastDiagnostics = { errorCode: code, message: error instanceof Error ? error.message : String(error) };
    setStatus(t('statusScanError', [`${code}: ${error instanceof Error ? error.message : String(error)}`]));
  } finally {
    scanBtn.disabled = false;
    scanBtn.textContent = t('scanBtn');
  }
});

exportBtn.addEventListener('click', async () => {
  const items = getSelectedDownloadableItems();
  if (items.length === 0) return;

  exportBtn.disabled = true;
  setStatus(t('statusSubmitting', [String(items.length)]));

  try {
    const response = await sendToBackground(MESSAGE_TYPES.EXPORT_MEDIA, {
      items,
      site: currentAdapter,
      productId: currentProductId,
      host: currentPageHost,
    });

    if (!response?.ok) {
      setStatus(t('statusExportError', [response?.error || 'unknown']));
      return;
    }

    renderBatchSummary(response);
    startStatusPolling();
  } catch (error) {
    setStatus(t('statusExportError', [error instanceof Error ? error.message : String(error)]));
  } finally {
    updateSelectionUi();
  }
});

retryFailedBtn.addEventListener('click', async () => {
  try {
    const response = await sendToBackground(MESSAGE_TYPES.RETRY_FAILED);
    if (response?.ok) {
      renderBatchSummary(response);
      startStatusPolling();
    }
  } catch (error) {
    setStatus(t('statusExportError', [error instanceof Error ? error.message : String(error)]));
  }
});

copyFailedBtn.addEventListener('click', async () => {
  const urls = (lastBatchSummary?.failedEntries || []).map((entry) => entry.url).filter(Boolean);
  if (urls.length === 0) return;
  await navigator.clipboard.writeText(urls.join('\n'));
  setStatus(t('failedUrlsCopied', [String(urls.length)]));
});

copyDiagBtn.addEventListener('click', async () => {
  const manifest = chrome.runtime.getManifest();
  const payload = {
    version: manifest.version,
    adapter: currentAdapter,
    productIdPresent: Boolean(currentProductId),
    diagnostics: lastDiagnostics,
    batch: lastBatchSummary
      ? {
          total: lastBatchSummary.total,
          completed: lastBatchSummary.completed,
          failed: lastBatchSummary.failed,
          errorCounts: lastBatchSummary.errorCounts,
        }
      : null,
  };
  await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
  setStatus(t('diagnosticsCopied'));
});

selectAllBtn.addEventListener('click', () => {
  for (const item of getVisibleItems()) {
    if (!item.streamOnly) selectedIds.add(item.id);
  }
  renderMediaGrid();
});

clearSelectionBtn.addEventListener('click', () => {
  for (const item of getVisibleItems()) {
    selectedIds.delete(item.id);
  }
  renderMediaGrid();
});

for (const el of [includeImagesEl, includeVideosEl, starFilterEl]) {
  el.addEventListener('change', () => {
    saveSettings();
    renderMediaGrid();
  });
}

(async function init() {
  applyI18n();
  await loadSettings();
  await pollExportStatus();
  if (lastBatchSummary && !lastBatchSummary.finished) {
    startStatusPolling();
  }
})();
