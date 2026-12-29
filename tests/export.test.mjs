import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMetadataRows, metadataToCsv, metadataToJson } from '../src/shared/metadata-export.js';
import { createZipBlob, crc32, isZipSupportedOrigin, originPatternForUrl } from '../src/shared/zip-store.js';

const items = [{
  type: 'image', rating: 1, productId: 'B012345678', variant: '=cmd', reviewDate: '2026-01-01',
  url: 'https://m.media-amazon.com/images/I/abc.jpg', thumbnailUrl: '', sourceUrl: 'https://www.amazon.com/dp/B012345678',
  author: 'Should Not Export', reviewText: 'secret text',
}];

test('metadata excludes author and review text, guards formulas', () => {
  const rows = buildMetadataRows(items, { site: 'amazon', host: 'www.amazon.com' });
  const csv = metadataToCsv(rows);
  assert.ok(!csv.includes('Should Not Export'));
  assert.ok(!csv.includes('secret text'));
  assert.ok(csv.includes("'=cmd"));
  assert.ok(csv.startsWith('\uFEFFindex,type,rating'));
  const json = JSON.parse(metadataToJson(rows, { site: 'amazon' }));
  assert.equal(json.count, 1);
  assert.equal(json.items[0].product_id, 'B012345678');
});

test('zip store round-trips structure and crc', async () => {
  const data = new TextEncoder().encode('hello review');
  const blob = createZipBlob([{ name: 'a/b.txt', data }, { name: 'metadata.csv', data: new TextEncoder().encode('x,y') }]);
  const buf = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(buf.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(crc32(data), view.getUint32(14, true));
  // End of central directory is last 22 bytes, 2 entries.
  assert.equal(view.getUint32(buf.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(buf.length - 22 + 10, true), 2);
});

test('zip origin allowlist', () => {
  assert.equal(isZipSupportedOrigin('https://m.media-amazon.com/images/I/x.jpg'), true);
  assert.equal(isZipSupportedOrigin('https://ae01.alicdn.com/kf/x.jpg'), true);
  assert.equal(isZipSupportedOrigin('https://evil.example.com/x.jpg'), false);
  assert.equal(originPatternForUrl('https://m.media-amazon.com/x.jpg'), 'https://m.media-amazon.com/*');
  assert.equal(originPatternForUrl('http://m.media-amazon.com/x.jpg'), null);
});
