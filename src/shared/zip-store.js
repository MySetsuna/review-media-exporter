/**
 * Zero-dependency ZIP writer (store method, no compression).
 * Review media (JPEG/WebP/MP4) is already compressed, so storing avoids
 * CPU/memory blow-ups and keeps the bundle auditable for CWS review.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

/**
 * @param {Array<{name: string, data: Uint8Array}>} files
 * @returns {Blob} application/zip blob (also works in Node >=18)
 */
export function createZipBlob(files, date = new Date()) {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = dosDateTime(date);
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of files || []) {
    const nameBytes = encoder.encode(String(file.name).replaceAll('\\', '/'));
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // store
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, (files || []).length, true);
  end.setUint16(10, (files || []).length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

export const ZIP_LIMITS = Object.freeze({
  maxTotalBytes: 150 * 1024 * 1024,
  maxFileBytes: 50 * 1024 * 1024,
  concurrency: 3,
});

/** Origin patterns that may be requested via optional_host_permissions. */
export const ZIP_CDN_ORIGINS = Object.freeze([
  'https://*.media-amazon.com/*',
  'https://*.ssl-images-amazon.com/*',
  'https://*.images-amazon.com/*',
  'https://*.alicdn.com/*',
  'https://*.aliexpress-media.com/*',
]);

export function originPatternForUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    return `https://${u.hostname}/*`;
  } catch { return null; }
}

export function isZipSupportedOrigin(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /(^|\.)(media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com|alicdn\.com|aliexpress-media\.com)$/.test(host);
  } catch { return false; }
}
