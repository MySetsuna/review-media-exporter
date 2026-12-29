import { resolveAdapter } from '../adapters/registry.js';
import { ERROR_CODES, MESSAGE_TYPES } from '../shared/constants.js';

if (!globalThis.__REVIEW_MEDIA_EXPORTER_LOADED__) {
  globalThis.__REVIEW_MEDIA_EXPORTER_LOADED__ = true;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    // Synchronously decline unrelated messages so the messaging port never hangs.
    if (message?.type !== MESSAGE_TYPES.SCAN_MEDIA) {
      return false;
    }

    try {
      const adapter = resolveAdapter(window.location.href);
      const result = adapter.extractWithDiagnostics(document, message.payload?.options);

      sendResponse({
        ok: true,
        adapter: adapter.name,
        productId: result.productId,
        pageTitle: document.title,
        url: window.location.href,
        items: result.items,
        diagnostics: result.diagnostics,
      });
    } catch (error) {
      sendResponse({
        ok: false,
        errorCode: ERROR_CODES.SCAN_FAILED,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return false;
  });
}
