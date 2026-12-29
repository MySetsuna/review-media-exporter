const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp']);
const ALLOWED_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'm3u8']);

/**
 * Normalize a candidate URL against a base URL and filter out invalid/data/blob URLs.
 * @param {string} rawUrl
 * @param {string} baseUrl
 * @returns {string | null}
 */
export function normalizeMediaUrl(rawUrl, baseUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Parse an HTML srcset attribute and return the highest-resolution candidate URL.
 * @param {string | null | undefined} srcset
 * @returns {string | null}
 */
export function parseSrcset(srcset) {
  if (!srcset || typeof srcset !== 'string') return null;
  const entries = srcset
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const tokens = part.split(/\s+/);
      const url = tokens[0];
      const descriptor = tokens[1] || '';
      let score = 1;
      const wMatch = descriptor.match(/^(\d+)w$/i);
      const xMatch = descriptor.match(/^(\d+(?:\.\d+)?)x$/i);
      if (wMatch) {
        score = Number(wMatch[1]);
      } else if (xMatch) {
        score = Number(xMatch[1]) * 1000;
      }
      return { url, score };
    })
    .filter((entry) => entry.url && !entry.url.startsWith('data:'));

  if (entries.length === 0) return null;
  entries.sort((a, b) => b.score - a.score);
  return entries[0].url;
}

/**
 * Extract the first HTTP(S) URL from a CSS background-image value.
 * @param {string | null | undefined} bgValue
 * @returns {string | null}
 */
export function extractCssBackgroundUrl(bgValue) {
  if (!bgValue || typeof bgValue !== 'string' || bgValue === 'none') return null;
  const match = bgValue.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
  return match ? match[1].trim() : null;
}

/**
 * Deduplicate media items by their normalized URL while preserving order.
 * @template {{ url: string }} T
 * @param {T[]} items
 * @returns {T[]}
 */
export function deduplicateMedia(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item?.url || seen.has(item.url)) continue;
    seen.add(item.url);
    result.push(item);
  }
  return result;
}

/**
 * Sanitize a single filename segment for safe cross-OS usage.
 * @param {string} input
 * @param {string} [fallback='file']
 * @returns {string}
 */
export function sanitizeFilenameSegment(input, fallback = 'file') {
  if (!input || typeof input !== 'string') return fallback;
  const cleaned = input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.\s]+|[_.\s]+$/g, '')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

/**
 * Sanitize a multi-segment relative folder path (preserving forward slashes)
 * and stripping traversal segments like "." or "..".
 * @param {string} rawPath
 * @param {string} [fallback='review-media']
 * @returns {string}
 */
export function sanitizeRelativePath(rawPath, fallback = 'review-media') {
  if (!rawPath || typeof rawPath !== 'string') return fallback;
  const normalized = rawPath.replace(/\\/g, '/');
  const segments = normalized
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => sanitizeFilenameSegment(seg, ''))
    .filter(Boolean);

  return segments.length > 0 ? segments.join('/') : fallback;
}

/**
 * Return true if the URL points to an HLS playlist (.m3u8) that cannot be
 * directly saved as a single video file via chrome.downloads.
 * @param {string} url
 * @returns {boolean}
 */
export function isHlsStreamUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return /\.m3u8$/i.test(parsed.pathname) || parsed.searchParams.get('format') === 'm3u8';
  } catch {
    return /\.m3u8(\?|$)/i.test(url);
  }
}

/**
 * Infer a file extension from URL pathname, query parameters, and fallback media type.
 * @param {string} url
 * @param {'image' | 'video'} mediaType
 * @returns {string}
 */
export function inferExtension(url, mediaType) {
  const allowed = mediaType === 'video' ? ALLOWED_VIDEO_EXTS : ALLOWED_IMAGE_EXTS;

  try {
    const parsed = new URL(url);
    const queryFormat = (
      parsed.searchParams.get('format') ||
      parsed.searchParams.get('fm') ||
      parsed.searchParams.get('ext') ||
      ''
    )
      .toLowerCase()
      .replace(/^\./, '');
    if (queryFormat && (ALLOWED_IMAGE_EXTS.has(queryFormat) || ALLOWED_VIDEO_EXTS.has(queryFormat))) {
      return queryFormat;
    }

    const pathname = parsed.pathname.toLowerCase();
    // Handle AliExpress-like double suffixes: foo.jpg_220x220.jpg_.webp or foo.jpg_.webp
    const trailingMatch = pathname.match(/\.([a-z0-9]{2,5})_$/);
    if (trailingMatch && (allowed.has(trailingMatch[1]) || ALLOWED_IMAGE_EXTS.has(trailingMatch[1]))) {
      return trailingMatch[1];
    }

    const match = pathname.match(/\.([a-z0-9]{2,5})$/);
    if (match) {
      const ext = match[1];
      if (allowed.has(ext) || ALLOWED_IMAGE_EXTS.has(ext) || ALLOWED_VIDEO_EXTS.has(ext)) {
        return ext;
      }
    }
  } catch {
    // Fall back to default below.
  }

  return mediaType === 'video' ? 'mp4' : 'jpg';
}

/**
 * Build a deterministic, safe relative archive path for a downloaded media item.
 * @param {{
 *   folderPrefix?: string,
 *   site?: string,
 *   productId?: string | null,
 *   host?: string,
 *   rating?: number | null,
 *   type?: 'image' | 'video',
 *   url: string,
 *   index: number
 * }} params
 * @returns {string}
 */
export function buildArchiveFilename(params) {
  const {
    folderPrefix = 'review-media',
    site = 'generic',
    productId = '',
    host = '',
    rating = null,
    type = 'image',
    url,
    index,
  } = params;

  const bucket = productId || host || 'page';
  const dir = sanitizeRelativePath(`${folderPrefix}/${site}/${bucket}`, 'review-media');
  const ext = inferExtension(url, type);
  const paddedIndex = String(index + 1).padStart(3, '0');
  const parts = [];

  if (typeof rating === 'number' && rating >= 1 && rating <= 5) {
    parts.push(`${Math.round(rating)}star`);
  }
  parts.push(type === 'video' ? 'video' : 'photo');
  parts.push(paddedIndex);

  return `${dir}/${parts.join('_')}.${ext}`;
}
