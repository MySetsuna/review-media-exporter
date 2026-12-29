import { MEDIA_TYPES } from '../shared/constants.js';
import { deduplicateMedia, normalizeMediaUrl } from '../shared/media-utils.js';

/**
 * Base class for site-specific review media adapters.
 * Subclasses should override `match`, `getReviewContainers`, and `normalizeUrl`.
 */
export class BaseReviewAdapter {
  name = 'base';

  /**
   * @param {URL} _url
   * @returns {boolean}
   */
  match(_url) {
    return false;
  }

  /**
   * Override in site adapters to rewrite thumbnail URLs to full-resolution URLs.
   * @param {string} url
   * @returns {string}
   */
  normalizeUrl(url) {
    return url;
  }

  /**
   * Return candidate DOM containers that hold review content.
   * @param {Document} doc
   * @returns {Element[]}
   */
  getReviewContainers(doc) {
    const selectors = [
      '[data-hook="review"]',
      '[class*="review"]',
      '[id*="review"]',
      '[class*="comment"]',
    ];
    const matched = doc.querySelectorAll(selectors.join(','));
    return matched.length > 0 ? Array.from(matched) : [doc.body];
  }

  /**
   * Extract normalized, deduplicated media items from the document.
   * @param {Document} doc
   * @param {{ includeImages?: boolean, includeVideos?: boolean }} [options]
   */
  extractMedia(doc, options = {}) {
    const { includeImages = true, includeVideos = true } = options;
    const baseUrl = doc.location?.href || '';
    const containers = this.getReviewContainers(doc);
    const rawItems = [];

    for (const container of containers) {
      if (!container) continue;

      if (includeImages) {
        const imgs = container.querySelectorAll('img');
        for (const img of imgs) {
          const candidate =
            img.getAttribute('data-src') ||
            img.getAttribute('data-original') ||
            img.currentSrc ||
            img.getAttribute('src');
          const normalized = normalizeMediaUrl(candidate, baseUrl);
          if (!normalized) continue;

          // Skip tiny tracking pixels or UI icons when dimensions are known.
          const width = img.naturalWidth || img.width || 0;
          const height = img.naturalHeight || img.height || 0;
          if ((width > 0 && width < 48) || (height > 0 && height < 48)) {
            continue;
          }

          const finalUrl = this.normalizeUrl(normalized);
          rawItems.push({
            id: finalUrl,
            type: MEDIA_TYPES.IMAGE,
            url: finalUrl,
            thumbnailUrl: normalized,
            alt: img.alt || '',
          });
        }
      }

      if (includeVideos) {
        const videos = container.querySelectorAll('video');
        for (const video of videos) {
          const sourceEl = video.querySelector('source');
          const candidate =
            video.currentSrc ||
            video.getAttribute('src') ||
            sourceEl?.getAttribute('src');
          const normalized = normalizeMediaUrl(candidate, baseUrl);
          if (!normalized) continue;

          const finalUrl = this.normalizeUrl(normalized);
          rawItems.push({
            id: finalUrl,
            type: MEDIA_TYPES.VIDEO,
            url: finalUrl,
            thumbnailUrl: normalizeMediaUrl(video.getAttribute('poster'), baseUrl) || '',
            alt: '',
          });
        }
      }
    }

    return deduplicateMedia(rawItems);
  }
}

/**
 * Fallback generic adapter used when no site-specific adapter matches.
 */
export class GenericReviewAdapter extends BaseReviewAdapter {
  name = 'generic';

  match() {
    return true;
  }
}

/**
 * Resolve the best matching adapter for the given URL.
 * @param {string} href
 * @param {BaseReviewAdapter[]} [adapters]
 * @returns {BaseReviewAdapter}
 */
export function resolveAdapter(href, adapters = []) {
  const parsed = new URL(href);
  for (const adapter of adapters) {
    if (adapter.match(parsed)) {
      return adapter;
    }
  }
  return new GenericReviewAdapter();
}
