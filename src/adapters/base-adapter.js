import { MEDIA_ROLES, MEDIA_TYPES } from '../shared/constants.js';
import {
  deduplicateMedia,
  extractCssBackgroundUrl,
  isHlsStreamUrl,
  normalizeMediaUrl,
  parseSrcset,
} from '../shared/media-utils.js';

/**
 * Remove descendant elements whose ancestor is already present in the list
 * to avoid duplicate O(n^2) scanning across nested review containers.
 * @param {Element[]} elements
 * @returns {Element[]}
 */
export function filterTopLevelContainers(elements) {
  const unique = Array.from(new Set(elements.filter(Boolean)));
  return unique.filter(
    (el) => !unique.some((other) => other !== el && typeof other.contains === 'function' && other.contains(el))
  );
}

/**
 * Heuristic check to skip obvious UI icons, avatars, or badges by URL/alt/class.
 * @param {string} url
 * @param {Element} el
 * @returns {boolean}
 */
export function isLikelyNonReviewAsset(url, el) {
  const lowerUrl = (url || '').toLowerCase();
  if (
    /\/(avatar|profile|badge|sprite|icon|logo|emoji|blank|pixel|spacer|placeholder)\b/.test(lowerUrl) ||
    /transparent-pixel|grey-pixel|1x1\./.test(lowerUrl)
  ) {
    return true;
  }
  const className = typeof el?.className === 'string' ? el.className.toLowerCase() : '';
  const alt = typeof el?.getAttribute === 'function' ? (el.getAttribute('alt') || '').toLowerCase() : '';
  if (/\b(avatar|profile-pic|user-icon|logo|badge-icon)\b/.test(className)) {
    return true;
  }
  if (alt === 'avatar' || alt === 'profile photo' || alt === 'reviewer avatar') {
    return true;
  }
  return false;
}

/**
 * Pick the highest quality image candidate URL from an <img> (and optional parent <picture>).
 * @param {Element} img
 * @param {string} baseUrl
 * @returns {{ rawCandidate: string | null, thumbnailCandidate: string | null }}
 */
export function pickImageCandidates(img, baseUrl) {
  const picture = typeof img.closest === 'function' ? img.closest('picture') : null;
  const pictureSource = picture?.querySelector?.('source[srcset]') || null;
  const pictureSrc = parseSrcset(pictureSource?.getAttribute?.('srcset'));
  const imgSrcset = parseSrcset(img.getAttribute?.('srcset'));

  const dataFull =
    img.getAttribute?.('data-old-hires') ||
    img.getAttribute?.('data-large') ||
    img.getAttribute?.('data-original') ||
    img.getAttribute?.('data-lazy-src') ||
    img.getAttribute?.('data-src');

  const displaySrc = img.currentSrc || img.getAttribute?.('src');
  const rawCandidate = dataFull || pictureSrc || imgSrcset || displaySrc || null;
  const thumbnailCandidate = normalizeMediaUrl(displaySrc || rawCandidate, baseUrl);

  return { rawCandidate, thumbnailCandidate };
}

/**
 * Base class for site-specific review media adapters.
 * Subclasses override `match`, `getReviewContainers`, `extractProductId`,
 * `extractReviewContext`, `shouldSkipImage`, and `normalizeUrl`.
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
   * Extract a stable product identifier (e.g. ASIN, AliExpress itemId).
   * @param {URL} _url
   * @param {Document} _doc
   * @returns {string | null}
   */
  extractProductId(_url, _doc) {
    return null;
  }

  /**
   * Override in site adapters to extract review metadata from a container element.
   * @param {Element} _container
   * @returns {{ rating?: number | null, variant?: string, reviewDate?: string, author?: string, reviewText?: string }}
   */
  extractReviewContext(_container) {
    return {
      rating: null,
      variant: '',
      reviewDate: '',
      author: '',
      reviewText: '',
    };
  }

  /**
   * Site-specific hook to filter out avatars, badges, or non-review thumbnails.
   * @param {string} url
   * @param {Element} el
   * @returns {boolean}
   */
  shouldSkipImage(url, el) {
    return isLikelyNonReviewAsset(url, el);
  }

  /**
   * Return candidate DOM containers that hold review content.
   * @param {Document} doc
   * @returns {Element[]}
   */
  getReviewContainers(doc) {
    const selectors = [
      '[data-hook="review"]',
      '[data-review-id]',
      'article[class*="review"]',
      'li[class*="review"]',
      'div[class*="review-item"]',
      'div[class*="review-card"]',
      'div[class*="comment-item"]',
    ];
    const matched = Array.from(doc.querySelectorAll(selectors.join(',')));
    if (matched.length > 0) {
      return filterTopLevelContainers(matched);
    }
    const fallback = doc.querySelectorAll('[class*="review"], [id*="review"]');
    if (fallback.length > 0) {
      return filterTopLevelContainers(Array.from(fallback));
    }
    return doc.body ? [doc.body] : [];
  }

  /**
   * Extract normalized, deduplicated media items and lightweight diagnostics.
   * @param {Document} doc
   * @param {{ includeImages?: boolean, includeVideos?: boolean }} [options]
   */
  extractWithDiagnostics(doc, options = {}) {
    const { includeImages = true, includeVideos = true } = options;
    const baseUrl = doc.location?.href || '';
    let parsedUrl = null;
    try {
      parsedUrl = baseUrl ? new URL(baseUrl) : null;
    } catch {
      parsedUrl = null;
    }

    const productId = parsedUrl ? this.extractProductId(parsedUrl, doc) : null;
    const containers = this.getReviewContainers(doc);
    const rawItems = [];

    for (const container of containers) {
      if (!container) continue;
      const context = this.extractReviewContext(container);

      if (includeImages) {
        const imgs = container.querySelectorAll?.('img') || [];
        for (const img of imgs) {
          const { rawCandidate, thumbnailCandidate } = pickImageCandidates(img, baseUrl);
          const normalized = normalizeMediaUrl(rawCandidate, baseUrl);
          if (!normalized) continue;

          // Only filter by dimensions when naturalWidth/Height are genuinely loaded;
          // avoid discarding lazy-loaded thumbnails with small CSS placeholders.
          const natW = img.naturalWidth || 0;
          const natH = img.naturalHeight || 0;
          if ((natW > 0 && natW < 48) || (natH > 0 && natH < 48)) {
            continue;
          }

          const finalUrl = this.normalizeUrl(normalized);
          if (this.shouldSkipImage(finalUrl, img) || this.shouldSkipImage(normalized, img)) {
            continue;
          }

          rawItems.push({
            id: finalUrl,
            type: MEDIA_TYPES.IMAGE,
            mediaRole: MEDIA_ROLES.REVIEW_PHOTO,
            url: finalUrl,
            thumbnailUrl: thumbnailCandidate || normalized,
            alt: img.getAttribute?.('alt') || '',
            width: natW || null,
            height: natH || null,
            productId: productId || null,
            rating: context.rating ?? null,
            variant: context.variant || '',
            reviewDate: context.reviewDate || '',
            author: context.author || '',
            reviewText: context.reviewText || '',
            sourceUrl: baseUrl,
            streamOnly: false,
          });
        }

        // Capture CSS background-image review thumbnails if present
        const bgEls = container.querySelectorAll?.('[style*="background-image"]') || [];
        for (const el of bgEls) {
          const styleAttr = el.getAttribute?.('style') || '';
          const rawBg = extractCssBackgroundUrl(styleAttr);
          const normalized = normalizeMediaUrl(rawBg, baseUrl);
          if (!normalized) continue;
          const finalUrl = this.normalizeUrl(normalized);
          if (this.shouldSkipImage(finalUrl, el)) continue;

          rawItems.push({
            id: finalUrl,
            type: MEDIA_TYPES.IMAGE,
            mediaRole: MEDIA_ROLES.REVIEW_PHOTO,
            url: finalUrl,
            thumbnailUrl: normalized,
            alt: '',
            width: null,
            height: null,
            productId: productId || null,
            rating: context.rating ?? null,
            variant: context.variant || '',
            reviewDate: context.reviewDate || '',
            author: context.author || '',
            reviewText: context.reviewText || '',
            sourceUrl: baseUrl,
            streamOnly: false,
          });
        }
      }

      if (includeVideos) {
        const videos = container.querySelectorAll?.('video') || [];
        for (const video of videos) {
          const sourceEl = video.querySelector?.('source');
          const candidate =
            video.getAttribute?.('data-video-url') ||
            video.getAttribute?.('data-src') ||
            video.currentSrc ||
            video.getAttribute?.('src') ||
            sourceEl?.getAttribute?.('src');
          const normalized = normalizeMediaUrl(candidate, baseUrl);
          if (!normalized) continue;

          const finalUrl = this.normalizeUrl(normalized);
          const poster = normalizeMediaUrl(video.getAttribute?.('poster'), baseUrl) || '';
          const streamOnly = isHlsStreamUrl(finalUrl);

          rawItems.push({
            id: finalUrl,
            type: MEDIA_TYPES.VIDEO,
            mediaRole: MEDIA_ROLES.REVIEW_VIDEO,
            url: finalUrl,
            thumbnailUrl: poster,
            alt: '',
            width: null,
            height: null,
            productId: productId || null,
            rating: context.rating ?? null,
            variant: context.variant || '',
            reviewDate: context.reviewDate || '',
            author: context.author || '',
            reviewText: context.reviewText || '',
            sourceUrl: baseUrl,
            streamOnly,
          });
        }
      }
    }

    const items = deduplicateMedia(rawItems);
    return {
      items,
      productId,
      diagnostics: {
        adapter: this.name,
        containerCount: containers.length,
        rawCount: rawItems.length,
        dedupedCount: items.length,
        streamCount: items.filter((item) => item.streamOnly).length,
      },
    };
  }

  /**
   * Convenience wrapper returning only deduplicated items.
   * @param {Document} doc
   * @param {{ includeImages?: boolean, includeVideos?: boolean }} [options]
   */
  extractMedia(doc, options = {}) {
    return this.extractWithDiagnostics(doc, options).items;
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
