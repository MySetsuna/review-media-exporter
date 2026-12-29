import { AliExpressReviewAdapter } from './aliexpress-adapter.js';
import { AmazonReviewAdapter } from './amazon-adapter.js';
import { GenericReviewAdapter } from './base-adapter.js';

/**
 * Create the ordered list of site-specific review adapters.
 */
export function createAdapters() {
  return [
    new AmazonReviewAdapter(),
    new AliExpressReviewAdapter(),
  ];
}

/**
 * Resolve the best matching adapter for the given URL.
 * @param {string} href
 * @param {Array<{ match: (url: URL) => boolean }>} [adapters]
 */
export function resolveAdapter(href, adapters = createAdapters()) {
  const parsed = new URL(href);
  for (const adapter of adapters) {
    if (adapter.match(parsed)) {
      return adapter;
    }
  }
  return new GenericReviewAdapter();
}
