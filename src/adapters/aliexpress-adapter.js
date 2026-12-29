import { BaseReviewAdapter, filterTopLevelContainers, isLikelyNonReviewAsset } from './base-adapter.js';

const ALIEXPRESS_HOST_PATTERN = /(^|\.)aliexpress\.(com|us|ru)$/i;

/**
 * @param {URL} url
 * @returns {boolean}
 */
export function isAliExpressHost(url) {
  return ALIEXPRESS_HOST_PATTERN.test(url.hostname || '');
}

/**
 * Extract numeric product ID from AliExpress item URLs.
 * @param {URL} url
 * @returns {string | null}
 */
export function extractAliExpressProductId(url) {
  const path = url?.pathname || '';
  const match = path.match(/\/item\/(\d{6,})(?:\.html)?/i);
  if (match) return match[1];

  const queryId = url?.searchParams?.get('productId') || url?.searchParams?.get('itemId');
  if (queryId && /^\d{6,}$/.test(queryId)) {
    return queryId;
  }
  return null;
}

/**
 * Strip AliExpress CDN thumbnail size suffixes to recover original review images.
 * Examples:
 * - https://ae01.alicdn.com/kf/Abc123.jpg_220x220.jpg_.webp -> .../Abc123.jpg
 * - https://ae01.alicdn.com/kf/Abc123.png_50x50.png -> .../Abc123.png
 * - https://ae01.alicdn.com/kf/Abc123.jpg_.webp -> .../Abc123.jpg
 * @param {string} url
 * @returns {string}
 */
export function normalizeAliExpressImageUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (!/alicdn\.com|aliexpress-media\.com/i.test(url)) {
    return url;
  }

  let cleaned = url;
  // Strip trailing _220x220.jpg_.webp or _220x220q75.jpg_.avif or _220x220.jpg
  cleaned = cleaned.replace(/_\d+x\d+(?:q\d+)?\.(?:jpg|jpeg|png|webp|avif)(?:_\.(?:webp|avif))?(\?.*)?$/i, '$1');
  // Strip trailing _.webp / _.avif wrapper after an original extension
  cleaned = cleaned.replace(/(\.(?:jpg|jpeg|png|webp|gif))_\.(?:webp|avif)(\?.*)?$/i, '$1$2');
  return cleaned;
}

/**
 * Parse a 1-5 rating from AliExpress star width styles or text (e.g. "width: 80%" -> 4).
 * @param {string} rawText
 * @param {string} [styleAttr='']
 * @returns {number | null}
 */
export function parseAliExpressRating(rawText, styleAttr = '') {
  if (styleAttr && typeof styleAttr === 'string') {
    const pctMatch = styleAttr.match(/width\s*:\s*(\d+(?:\.\d+)?)\s*%/i);
    if (pctMatch) {
      const stars = Math.round((Number(pctMatch[1]) / 20) * 10) / 10;
      if (stars >= 1 && stars <= 5) return Math.round(stars);
    }
  }
  if (rawText && typeof rawText === 'string') {
    const numMatch = rawText.match(/\b([1-5](?:\.\d)?)\s*(?:\/\s*5|stars?|星)/i);
    if (numMatch) {
      const value = Number(numMatch[1]);
      if (value >= 1 && value <= 5) return Math.round(value);
    }
  }
  return null;
}

/**
 * Filter out AliExpress UI icons, country flags, buyer avatars, and SKU swatches.
 * @param {string} url
 * @param {Element} el
 * @returns {boolean}
 */
export function isAliExpressAvatarOrBadge(url, el) {
  const lower = (url || '').toLowerCase();
  if (
    lower.includes('/flag/') ||
    lower.includes('head-img') ||
    lower.includes('avatar') ||
    lower.includes('sns_') ||
    lower.includes('icon') ||
    lower.includes('watermark')
  ) {
    return true;
  }
  const className = typeof el?.className === 'string' ? el.className.toLowerCase() : '';
  if (
    className.includes('avatar') ||
    className.includes('flag') ||
    className.includes('country') ||
    className.includes('sku')
  ) {
    return true;
  }
  return false;
}

/**
 * AliExpress review media adapter targeting rendered buyer feedback sections.
 */
export class AliExpressReviewAdapter extends BaseReviewAdapter {
  name = 'aliexpress';

  match(url) {
    return isAliExpressHost(url);
  }

  normalizeUrl(url) {
    return normalizeAliExpressImageUrl(url);
  }

  extractProductId(url) {
    return extractAliExpressProductId(url);
  }

  shouldSkipImage(url, el) {
    return isAliExpressAvatarOrBadge(url, el) || isLikelyNonReviewAsset(url, el);
  }

  getReviewContainers(doc) {
    const selectors = [
      '[class*="list--itemBox"]',
      '[class*="feedback-item"]',
      '.feedback-list-wrap .feedback-item',
      '[data-pl="review-item"]',
      '[class*="review-item"]',
      '#nav-review',
    ];
    const matched = Array.from(doc.querySelectorAll(selectors.join(',')));
    return filterTopLevelContainers(matched);
  }

  extractReviewContext(container) {
    const starEl = container.querySelector?.(
      '[class*="star-view"] span, [class*="star"] [style*="width"], [aria-label*="star"]'
    );
    const starText =
      starEl?.getAttribute?.('aria-label') ||
      starEl?.textContent?.trim() ||
      '';
    const starStyle = starEl?.getAttribute?.('style') || '';

    const variantText =
      container.querySelector?.('[class*="itemInfo"], [class*="user-order-info"]')?.textContent?.trim() || '';
    const dateText =
      container.querySelector?.('[class*="itemDate"], [class*="r-time"]')?.textContent?.trim() || '';
    const authorText =
      container.querySelector?.('[class*="itemName"], [class*="user-name"]')?.textContent?.trim() || '';
    const bodyText =
      container.querySelector?.('[class*="itemReview"], [class*="buyer-feedback"]')?.textContent?.trim().slice(0, 280) || '';

    return {
      rating: parseAliExpressRating(starText, starStyle),
      variant: variantText,
      reviewDate: dateText,
      author: authorText,
      reviewText: bodyText,
    };
  }
}
