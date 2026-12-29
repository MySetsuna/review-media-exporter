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
 * Send a message to a specific tab's content script.
 * @param {number} tabId
 * @param {string} type
 * @param {Record<string, any>} [payload]
 * @returns {Promise<any>}
 */
export function sendToTab(tabId, type, payload = {}) {
  return chrome.tabs.sendMessage(tabId, { type, payload });
}
