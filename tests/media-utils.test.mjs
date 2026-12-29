import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRelativePath, inferExtension, parseSrcset, deduplicateMedia, isHlsStreamUrl } from '../src/shared/media-utils.js';
test('path segments preserved, traversal removed', () => {
  assert.equal(sanitizeRelativePath('review-media/amazon/B0123'), 'review-media/amazon/B0123');
  assert.ok(!sanitizeRelativePath('../etc/passwd').includes('..'));
});
test('extension inference', () => {
  assert.equal(inferExtension('https://x/a.jpg?format=webp', 'image'), 'webp');
  assert.equal(inferExtension('https://x/v.m3u8', 'video'), 'm3u8');
  assert.ok(isHlsStreamUrl('https://x/v.m3u8'));
});
test('srcset picks largest', () => {
  assert.match(parseSrcset('a.jpg 100w, b.jpg 800w'), /b\.jpg/);
});
test('dedupe by url', () => {
  assert.equal(deduplicateMedia([{url:'a'},{url:'a'},{url:'b'}]).length, 2);
});
