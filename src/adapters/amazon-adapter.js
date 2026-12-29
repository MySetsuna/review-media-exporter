import { MEDIA_ROLES, MEDIA_TYPES } from '../shared/constants.js';
import { deduplicateMedia, isHlsStreamUrl, normalizeMediaUrl } from '../shared/media-utils.js';
import { BaseReviewAdapter, filterTopLevelContainers, isLikelyNonReviewAsset } from './base-adapter.js';

const AMAZON_HOST_PATTERN = /(^|\.)amazon\.(com|co\.uk|de|co\.jp|ca|fr|es|it|com\.au|com\.mx|com\.br|in|nl|se|pl|sg|ae|sa|com\.tr|com\.be)$/i;

/**
 * @param {URL} url
 * @returns {boolean}
 */
export function isAmazonHost(url) {
  return AMAZON_HOST_PATTERN.test(url.hostname || '');
}

/**
 * Extract a 10-character ASIN from common Amazon product and review URLs.
 * @param {URL} url
 * @param {Document | null} [doc]
 * @returns {string | null}
 */
export function extractAmazonAsin(url, doc = null) {
  const path = url?.pathname || '';
  const pathMatch = path.match(/\/(?:dp|gp\/product|product-reviews|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i);
  if (pathMatch) return pathMatch[1].toUpperCase();

  const queryAsin = url?.searchParams?.get('asin') || url?.searchParams?.get('ASIN');
  if (queryAsin && /^[A-Z0-9]{10}$/i.test(queryAsin)) {
    return queryAsin.toUpperCase();
  }

  const inputAsin = doc?.querySelector?.('#ASIN, input[name="ASIN"]')?.getAttribute?.('value');
  if (inputAsin && /^[A-Z0-9]{10}$/i.test(inputAsin)) {
    return inputAsin.toUpperCase();
  }

  return null;
}

/**
 * Strip Amazon dynamic resizing/cropping suffixes (e.g. ._SY88._CR0,0,88,88_ or ._SL1500_).
 * @param {string} url
 * @returns {string}
 */
export function normalizeAmazonImageUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (!/media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com/i.test(url)) {
    return url;
  }
  return url.replace(/\._[A-Za-z0-9,_-]+_\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i, '.$1$2');
}

/**
 * Parse a 1-5 star rating from Amazon aria/text strings (EN, DE, JP, FR, etc.).
 * @param {string} rawText
 * @returns {number | null}
 */
export function parseAmazonRating(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const match = rawText.match(/([1-5](?:[.,]\d)?)\s*(?:out of 5|von 5|sur 5|de 5|su 5|\/5|つ星のうち|stars?)/i);
  if (match) {
    const value = Number(match[1].replace(',', '.'));
    return Number.isFinite(value) && value >= 1 && value <= 5 ? value : null;
  }
  const jpMatch = rawText.match(/5つ星のうち\s*([1-5](?:\.\d)?)/);
  if (jpMatch) {
    const value = Number(jpMatch[1]);
    return Number.isFinite(value) && value >= 1 && value <= 5 ? value : null;
  }
  return null;
}

/**
 * Detect Amazon reviewer avatars, badges, or UI sprites.
 * @param {string} url
 * @returns {boolean}
 */
export function isAmazonAvatarUrl(url) {
  const lower = (url || '').toLowerCase();
  return (
    lower.includes('/avatar/') ||
    lower.includes('default-user') ||
    lower.includes('amazon-avatars') ||
    lower.includes('review-badges') ||
    lower.includes('vine-badge') ||
    lower.includes('sprite') ||
    lower.includes('transparent-pixel') ||
    lower.includes('grey-pixel')
  );
}

/**
 * Amazon review media adapter supporting /dp/ and /product-reviews/ pages.
 */
export class AmazonReviewAdapter extends BaseReviewAdapter {
  name = 'amazon';

  match(url) {
    return isAmazonHost(url);
  }

  normalizeUrl(url) {
    return normalizeAmazonImageUrl(url);
  }

  extractProductId(url, doc) {
    return extractAmazonAsin(url, doc);
  }

  shouldSkipImage(url, el) {
    if (isAmazonAvatarUrl(url) || isLikelyNonReviewAsset(url, el)) {
      return true;
    }
    const className = typeof el?.className === 'string' ? el.className.toLowerCase() : '';
    if (className.includes('a-profile') || className.includes('cr-avatar')) {
      return true;
    }
    return false;
  }

  getReviewContainers(doc) {
    const primary = Array.from(
      doc.querySelectorAll('[data-hook="review"], [id^="customer_review-"], div.review')
    );
    if (primary.length > 0) {
      return filterTopLevelContainers(primary);
    }
    const galleryFallback = Array.from(
      doc.querySelectorAll('[data-hook="cmps-review-image-tile"], #cm_cr-review_list')
    );
    return filterTopLevelContainers(galleryFallback);
  }

  extractReviewContext(container) {
    const starText =
      container
        .querySelector?.('[data-hook="review-star-rating"], [data-hook="cmps-review-star-rating"], i.review-rating')
        ?.textContent?.trim() || '';
    const dateText = container.querySelector?.('[data-hook="review-date"]')?.textContent?.trim() || '';
    const authorText = container.querySelector?.('.a-profile-name')?.textContent?.trim() || '';
    const variantText = container.querySelector?.('[data-hook="format-strip"]')?.textContent?.trim() || '';
    const bodyText =
      container.querySelector?.('[data-hook="review-body"]')?.textContent?.trim().slice(0, 280) || '';

    return {
      rating: parseAmazonRating(starText),
      variant: variantText,
      reviewDate: dateText,
      author: authorText,
      reviewText: bodyText,
    };
  }

  extractWithDiagnostics(doc, options = {}) {
    const base = super.extractWithDiagnostics(doc, options);
    const { includeVideos = true } = options;

    if (!includeVideos) {
      return base;
    }

    // Amazon review videos often expose direct URLs via data-video-url on video block containers.
    const baseUrl = doc.location?.href || '';
    const videoBlocks = doc.querySelectorAll?.(
      '[data-hook="review"] [data-video-url], [data-hook="review"] .cr-video-desktop[data-url]'
    ) || [];
    const extraVideos = [];

    for (const block of videoBlocks) {
      const candidate = block.getAttribute?.('data-video-url') || block.getAttribute?.('data-url');
      const normalized = normalizeMediaUrl(candidate, baseUrl);
      if (!normalized) continue;
      const poster = normalizeMediaUrl(
        block.getAttribute?.('data-thumbnail-url') || block.querySelector?.('img')?.getAttribute?.('src'),
        baseUrl
      ) || '';
      const container = block.closest?.('[data-hook="review"]') || block;
      const context = this.extractReviewContext(container);

      extraVideos.push({
        id: normalized,
        type: MEDIA_TYPES.VIDEO,
        mediaRole: MEDIA_ROLES.REVIEW_VIDEO,
        url: normalized,
        thumbnailUrl: poster ? this.normalizeUrl(poster) : '',
        alt: '',
        width: null,
        height: null,
        productId: base.productId || null,
        rating: context.rating ?? null,
        variant: context.variant || '',
        reviewDate: context.reviewDate || '',
        author: context.author || '',
        reviewText: context.reviewText || '',
        sourceUrl: baseUrl,
        streamOnly: isHlsStreamUrl(normalized),
      });
    }

    if (extraVideos.length === 0) {
      return base;
    }

    const merged = deduplicateMedia([...base.items, ...extraVideos]);
    return {
      items: merged,
      productId: base.productId,
      diagnostics: {
        ...base.diagnostics,
        rawCount: base.diagnostics.rawCount + extraVideos.length,
        dedupedCount: merged.length,
        streamCount: merged.filter((item) => item.streamOnly).length,
      },
    };
  }
}
