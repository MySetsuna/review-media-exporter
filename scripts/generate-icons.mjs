import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = resolve(__dirname, '../assets/icons');
const SIZES = [16, 32, 48, 128];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = clamp01(alpha);
  if (a <= 0) return;
  const inv = 1 - a;
  const prevA = buf[idx + 3] / 255;
  const outA = a + prevA * inv;
  if (outA <= 0) return;
  buf[idx] = Math.round((r * a + buf[idx] * prevA * inv) / outA);
  buf[idx + 1] = Math.round((g * a + buf[idx + 1] * prevA * inv) / outA);
  buf[idx + 2] = Math.round((b * a + buf[idx + 2] * prevA * inv) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function roundedRectSdf(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - hw + r;
  const dy = Math.abs(y - cy) - hh + r;
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return out + inside - r;
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const sub = size <= 32 ? 4 : 2;
  const invSub2 = 1 / (sub * sub);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < sub; sy += 1) {
        for (let sx = 0; sx < sub; sx += 1) {
          const u = (px + (sx + 0.5) / sub) / size; // 0..1
          const v = (py + (sy + 0.5) / sub) / size; // 0..1

          const bgDist = roundedRectSdf(u, v, 0.5, 0.5, 0.46, 0.46, 0.22);
          if (bgDist > 0.015) continue;

          const bgCoverage = clamp01(0.5 - bgDist * size);
          // Smooth blue gradient (#2563EB -> #0EA5E9)
          const t = clamp01(u * 0.65 + v * 0.35);
          let r = 29 + (14 - 29) * t;
          let g = 78 + (165 - 78) * t;
          let b = 216 + (233 - 216) * t;

          // Subtle inner photo/media frame border
          const frameOuter = roundedRectSdf(u, v, 0.5, 0.44, 0.29, 0.23, 0.06);
          const frameInner = roundedRectSdf(u, v, 0.5, 0.44, 0.225, 0.165, 0.03);
          const onFrame = frameOuter <= 0 && frameInner >= 0;

          // Minimal mountain + sun mark inside photo frame (tiny dot for small sizes)
          const sun = Math.hypot(u - 0.62, v - 0.365) <= 0.045;
          const mtnY = 0.545 - Math.max(0, 0.12 - Math.abs(u - 0.44)) * 0.85;
          const inMtn = frameInner < 0 && v <= 0.56 && v >= mtnY && u >= 0.29 && u <= 0.62;

          // Download arrow pill at bottom center
          const arrowShaft = Math.abs(u - 0.5) <= 0.042 && v >= 0.58 && v <= 0.77;
          const arrowHead = v >= 0.72 && v <= 0.845 && Math.abs(u - 0.5) <= (0.845 - v) * 1.15;
          const badgeCutout =
            roundedRectSdf(u, v, 0.5, 0.72, 0.15, 0.155, 0.08) <= 0 &&
            roundedRectSdf(u, v, 0.5, 0.44, 0.29, 0.23, 0.06) <= 0.01;

          if (badgeCutout) {
            r = 22 + (14 - 22) * t;
            g = 72 + (152 - 72) * t;
            b = 205 + (220 - 205) * t;
          }

          if (onFrame || sun || inMtn) {
            r = 255;
            g = 255;
            b = 255;
          }
          if (arrowShaft || arrowHead) {
            r = 255;
            g = 255;
            b = 255;
          }

          rSum += r * bgCoverage;
          gSum += g * bgCoverage;
          bSum += b * bgCoverage;
          aSum += bgCoverage;
        }
      }

      const idx = (py * size + px) * 4;
      const alpha = aSum * invSub2;
      if (alpha > 0) {
        blendPixel(
          buf,
          idx,
          rSum / (aSum || 1),
          gSum / (aSum || 1),
          bSum / (aSum || 1),
          alpha
        );
      }
    }
  }

  return encodePng(size, buf);
}

mkdirSync(ICONS_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  writeFileSync(resolve(ICONS_DIR, `icon-${size}.png`), png);
}
console.log(`Generated ${SIZES.length} icons in ${ICONS_DIR}`);
