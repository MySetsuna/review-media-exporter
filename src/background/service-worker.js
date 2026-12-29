import { DEFAULT_EXPORT_FOLDER, MESSAGE_TYPES } from '../shared/constants.js';
import { inferExtension, sanitizeFilenameSegment } from '../shared/media-utils.js';

/**
 * Trigger browser downloads for the selected media items.
 * @param {Array<{ url: string, type: 'image' | 'video' }>} items
 * @param {string} [folderName]
 * @returns {Promise<{ ok: boolean, started: number, failed: number, errors: string[] }>}
 */
async function handleExportMedia(items = [], folderName = DEFAULT_EXPORT_FOLDER) {
  const safeFolder = sanitizeFilenameSegment(folderName, DEFAULT_EXPORT_FOLDER);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  let started = 0;
  let failed = 0;
  const errors = [];

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item?.url) {
      failed += 1;
      continue;
    }

    const ext = inferExtension(item.url, item.type);
    const paddedIndex = String(index + 1).padStart(3, '0');
    const filename = `${safeFolder}/${timestamp}_${paddedIndex}.${ext}`;

    try {
      await chrome.downloads.download({
        url: item.url,
        filename,
        conflictAction: 'uniquify',
        saveAs: false,
      });
      started += 1;
    } catch (error) {
      failed += 1;
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return { ok: true, started, failed, errors };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === MESSAGE_TYPES.EXPORT_MEDIA) {
    const { items = [], folderName } = message.payload || {};
    handleExportMedia(items, folderName)
      .then((result) => sendResponse(result))
      .catch((error) =>
        sendResponse({
          ok: false,
          started: 0,
          failed: items.length,
          errors: [error instanceof Error ? error.message : String(error)],
        })
      );
    return true;
  }

  return false;
});
