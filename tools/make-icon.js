'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 1024;
const OUT_PATH = path.join(__dirname, '..', 'build', 'icon.png');

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function roundedRectSDF(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const hasPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(hasNeg && hasPos);
}

function blend(dst, r, g, b, a) {
  const inv = 1 - a;
  dst[0] = dst[0] * inv + r * a;
  dst[1] = dst[1] * inv + g * a;
  dst[2] = dst[2] * inv + b * a;
  dst[3] = Math.min(1, dst[3] + a * (1 - dst[3]));
}

function samplePixel(x, y) {
  const cx = 512;
  const cy = 512;
  const col = [0, 0, 0, 0];

  // Rounded square background (#111114)
  const bgDist = roundedRectSDF(x, y, cx, cy, 480, 480, 200);
  if (bgDist > 0.5) {
    return col;
  }

  // Subtle dark radial sheen inside the badge
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const sheen = Math.max(0, 1 - dist / 620) * 18;
  blend(col, 17 + sheen * 0.4, 17 + sheen * 0.4, 22 + sheen * 0.6, 1);

  // Subtle outer border ring
  if (bgDist > -8) {
    blend(col, 48, 48, 60, 0.9);
  }

  // Amber (#f59e0b) main ring (outer radius 380, width 56 -> inner 324)
  const ringOuter = 380;
  const ringInner = 324;
  // Leave a subtle break on the right side for the cyan sound-wave arc
  const angle = Math.atan2(dy, dx);
  const inRightGap = Math.abs(angle) < 0.48;
  if (dist <= ringOuter && dist >= ringInner && !inRightGap) {
    blend(col, 245, 158, 11, 1);
  }

  // Cyan (#06b6d4) sound-wave arcs on the right side
  const wave1 = dist >= 332 && dist <= 372 && Math.abs(angle) < 0.34;
  const wave2 = dist >= 402 && dist <= 434 && Math.abs(angle) < 0.25;
  if (wave1 || wave2) {
    blend(col, 6, 182, 212, 1);
  }

  // Centered amber play triangle (slightly shifted right visually)
  const tx1 = cx - 95;
  const ty1 = cy - 145;
  const tx2 = cx - 95;
  const ty2 = cy + 145;
  const tx3 = cx + 150;
  const ty3 = cy;
  if (pointInTriangle(x, y, tx1, ty1, tx2, ty2, tx3, ty3)) {
    blend(col, 245, 158, 11, 1);
  }

  return col;
}

function generate() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  const offsets = [0.25, 0.75];

  for (let y = 0; y < SIZE; y++) {
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0; // filter type: None

    for (let x = 0; x < SIZE; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const s = samplePixel(x + offsets[sx], y + offsets[sy]);
          r += s[0] * s[3];
          g += s[1] * s[3];
          b += s[2] * s[3];
          a += s[3];
        }
      }
      const p = rowStart + 1 + x * 4;
      if (a > 0) {
        raw[p] = Math.min(255, Math.round(r / a));
        raw[p + 1] = Math.min(255, Math.round(g / a));
        raw[p + 2] = Math.min(255, Math.round(b / a));
        raw[p + 3] = Math.min(255, Math.round((a / 4) * 255));
      } else {
        raw[p] = 0;
        raw[p + 1] = 0;
        raw[p + 2] = 0;
        raw[p + 3] = 0;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, png);
  console.log('Wrote icon:', OUT_PATH, `(${png.length} bytes, ${SIZE}x${SIZE})`);
}

generate();
