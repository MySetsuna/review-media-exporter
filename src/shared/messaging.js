import { ERROR_CODES } from './constants.js';

/**
 * Classify a runtime messaging/injection error into a stable error code.
 * @param {unknown} error
 * @returns {string}
 */
export function classifyMessagingError(error) {
  const msg = error instanceof Error ? error.message : String(error || '');
  const lower = msg.toLowerCase();
  if (lower.includes('cannot access') || lower.includes('extensions gallery') || lower.includes('chrome://')) {
    return ERROR_CODES.UNSUPPORTED_TAB;
  }
  if (lower.includes('receiving end does not exist') || lower.includes('message port closed')) {
    return ERROR_CODES.NO_RESPONSE;
  }
  return ERROR_CODES.SCAN_FAILED;
}

/**
 * Send a runtime message to the background service worker.
 * @param {string} type
 * @param {Record<string, any>} [payload]
 * @returns {Promise<any>}
 */
export function sendToBackground(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, payload });
}

/**
 * Send a message to a specific tab's content script with optional timeout.
 * @param {number} tabId
 * @param {string} type
 * @param {Record<string, any>} [payload]
 * @param {number} [timeoutMs=15000]
 * @returns {Promise<any>}
 */
export function sendToTab(tabId, type, payload = {}, timeoutMs = 15000) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Message timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([
    chrome.tabs.sendMessage(tabId, { type, payload }),
    timeoutPromise,
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
