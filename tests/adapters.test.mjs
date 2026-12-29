import test from 'node:test';
import assert from 'node:assert/strict';
import { isAmazonHost, extractAmazonAsin, normalizeAmazonImageUrl, parseAmazonRating } from '../src/adapters/amazon-adapter.js';
import { isAliExpressHost, extractAliExpressProductId, normalizeAliExpressImageUrl } from '../src/adapters/aliexpress-adapter.js';
import { resolveAdapter } from '../src/adapters/registry.js';
test('amazon host and asin', () => {
  assert.ok(isAmazonHost(new URL('https://www.amazon.co.uk/dp/B08N5WRWNW')));
  assert.equal(extractAmazonAsin(new URL('https://www.amazon.com/dp/B08N5WRWNW')), 'B08N5WRWNW');
  assert.equal(parseAmazonRating('4.0 out of 5 stars'), 4);
});
test('amazon hi-res strips size modifier', () => {
  const u = normalizeAmazonImageUrl('https://m.media-amazon.com/images/I/71abc._SY88_.jpg');
  assert.ok(!u.includes('_SY88_'));
});
test('aliexpress host id hi-res', () => {
  assert.ok(isAliExpressHost(new URL('https://www.aliexpress.com/item/1005001234567890.html')));
  assert.equal(String(extractAliExpressProductId(new URL('https://www.aliexpress.com/item/1005001234567890.html'))), '1005001234567890');
  const u = normalizeAliExpressImageUrl('https://ae01.alicdn.com/kf/Habc.jpg_50x50.jpg_.webp');
  assert.ok(!u.includes('50x50'));
});
test('registry resolves site adapters', () => {
  assert.match(resolveAdapter('https://www.amazon.com/dp/B08N5WRWNW').constructor.name, /Amazon/);
  assert.match(resolveAdapter('https://www.aliexpress.com/item/1.html').constructor.name, /AliExpress/);
});
