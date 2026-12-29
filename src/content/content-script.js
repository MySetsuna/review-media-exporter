(() => {
  if (globalThis.__REVIEW_MEDIA_EXPORTER_LOADED__) {
    return;
  }
  globalThis.__REVIEW_MEDIA_EXPORTER_LOADED__ = true;

  let depsPromise = null;

  function loadDependencies() {
    if (!depsPromise) {
      depsPromise = Promise.all([
        import(chrome.runtime.getURL('src/shared/constants.js')),
        import(chrome.runtime.getURL('src/adapters/base-adapter.js')),
      ]).then(([constants, adapterModule]) => ({
        MESSAGE_TYPES: constants.MESSAGE_TYPES,
        resolveAdapter: adapterModule.resolveAdapter,
      }));
    }
    return depsPromise;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      try {
        const { MESSAGE_TYPES, resolveAdapter } = await loadDependencies();
        if (message?.type !== MESSAGE_TYPES.SCAN_MEDIA) {
          return;
        }

        const adapter = resolveAdapter(window.location.href);
        const items = adapter.extractMedia(document, message.payload?.options);

        sendResponse({
          ok: true,
          adapter: adapter.name,
          pageTitle: document.title,
          url: window.location.href,
          items,
        });
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();

    return true;
  });
})();
