import { buildArchiveFilename } from './media-utils.js';

/**
 * Build privacy-minimized metadata rows for selected media.
 * Author names and review text are intentionally excluded: the export is for
 * archiving media provenance, not for redistributing reviewer content.
 */
export function buildMetadataRows(items, context = {}) {
  const { site = 'generic', productId = null, host = '', folderPrefix = 'review-media' } = context;
  return (items || []).map((item, index) => ({
    index: index + 1,
    type: item?.type === 'video' ? 'video' : 'image',
    rating: typeof item?.rating === 'number' ? item.rating : '',
    product_id: item?.productId || productId || '',
    variant: item?.variant || '',
    review_date: item?.reviewDate || '',
    media_url: item?.url || '',
    thumbnail_url: item?.thumbnailUrl || '',
    source_url: item?.sourceUrl || '',
    filename: item?.url
      ? buildArchiveFilename({
          folderPrefix, site, productId: item?.productId || productId || '', host,
          rating: item?.rating ?? null, type: item?.type === 'video' ? 'video' : 'image',
          url: item.url, index,
        })
      : '',
  }));
}

const COLUMNS = ['index','type','rating','product_id','variant','review_date','media_url','thumbnail_url','source_url','filename'];

function csvCell(value) {
  let s = String(value ?? '');
  // Spreadsheet formula-injection guard.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function metadataToCsv(rows) {
  const lines = [COLUMNS.join(',')];
  for (const row of rows || []) lines.push(COLUMNS.map((c) => csvCell(row[c])).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function metadataToJson(rows, context = {}) {
  return JSON.stringify({
    exported_at: new Date().toISOString(),
    site: context.site || 'generic',
    product_id: context.productId || null,
    count: (rows || []).length,
    items: rows || [],
  }, null, 2);
}
