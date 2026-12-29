/**
 * Normalize a candidate URL against a base URL and filter out invalid/data URLs.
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
 * Sanitize a string for safe filesystem usage across OSes.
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
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Infer a file extension from a media URL and fallback type.
 * @param {string} url
 * @param {'image' | 'video'} mediaType
 * @returns {string}
 */
export function inferExtension(url, mediaType) {
  try {
    const pathname = new URL(url).pathname;
    const match = pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (match) {
      return match[1].toLowerCase();
    }
  } catch {
    // Fallback to mediaType default below.
  }
  return mediaType === 'video' ? 'mp4' : 'jpg';
}
