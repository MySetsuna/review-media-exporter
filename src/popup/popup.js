import { MESSAGE_TYPES } from '../shared/constants.js';
import { sanitizeFilenameSegment } from '../shared/media-utils.js';
import { sendToBackground, sendToTab } from '../shared/messaging.js';

const scanBtn = document.getElementById('scanBtn');
const exportBtn = document.getElementById('exportBtn');
const includeImagesEl = document.getElementById('includeImages');
const includeVideosEl = document.getElementById('includeVideos');
const statusText = document.getElementById('statusText');
const adapterBadge = document.getElementById('adapterBadge');
const mediaListEl = document.getElementById('mediaList');

let scannedItems = [];
let currentPageHost = 'review-media';

function setStatus(text) {
  statusText.textContent = text;
}

function renderMediaList(items) {
  mediaListEl.innerHTML = '';

  if (items.length === 0) {
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of items.slice(0, 50)) {
    const row = document.createElement('div');
    row.className = 'media-item';

    const urlSpan = document.createElement('span');
    urlSpan.className = 'media-url';
    urlSpan.textContent = item.url;
    urlSpan.title = item.url;

    const typeSpan = document.createElement('span');
    typeSpan.className = 'media-type';
    typeSpan.textContent = item.type;

    row.append(urlSpan, typeSpan);
    fragment.appendChild(row);
  }
  mediaListEl.appendChild(fragment);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function scanTabWithFallback(tabId, options) {
  try {
    return await sendToTab(tabId, MESSAGE_TYPES.SCAN_MEDIA, { options });
  } catch {
    // Inject content script dynamically if the tab was open before extension reload.
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/content/content-script.js'],
    });
    return sendToTab(tabId, MESSAGE_TYPES.SCAN_MEDIA, { options });
  }
}

scanBtn.addEventListener('click', async () => {
  scanBtn.disabled = true;
  exportBtn.disabled = true;
  setStatus('正在扫描当前页面...');

  try {
    const tab = await getActiveTab();
    if (!tab?.id || !tab.url?.startsWith('http')) {
      setStatus('当前标签页不支持扫描（仅支持 http/https 页面）');
      return;
    }

    currentPageHost = sanitizeFilenameSegment(new URL(tab.url).hostname, 'review-media');
    const options = {
      includeImages: includeImagesEl.checked,
      includeVideos: includeVideosEl.checked,
    };

    const response = await scanTabWithFallback(tab.id, options);
    if (!response?.ok) {
      setStatus(`扫描失败: ${response?.error || '未知错误'}`);
      return;
    }

    scannedItems = response.items || [];
    adapterBadge.textContent = response.adapter || 'generic';
    renderMediaList(scannedItems);

    if (scannedItems.length === 0) {
      setStatus('未检测到符合条件的评价媒体资源');
    } else {
      setStatus(`共发现 ${scannedItems.length} 个媒体资源（预览前 50 项）`);
      exportBtn.disabled = false;
    }
  } catch (error) {
    setStatus(`扫描异常: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    scanBtn.disabled = false;
  }
});

exportBtn.addEventListener('click', async () => {
  if (scannedItems.length === 0) return;

  exportBtn.disabled = true;
  setStatus(`正在提交 ${scannedItems.length} 个下载任务...`);

  try {
    const response = await sendToBackground(MESSAGE_TYPES.EXPORT_MEDIA, {
      items: scannedItems,
      folderName: `review-media/${currentPageHost}`,
    });

    if (!response?.ok) {
      setStatus(`导出失败: ${response?.errors?.[0] || '未知错误'}`);
      return;
    }

    setStatus(`已开始下载 ${response.started} 个文件，失败 ${response.failed} 个`);
  } catch (error) {
    setStatus(`导出异常: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    exportBtn.disabled = scannedItems.length === 0;
  }
});
