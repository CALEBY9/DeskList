#!/usr/bin/env node
'use strict';

/**
 * Programmatically generates crisp DeskList icons (PNG + Windows multi-size ICO)
 * using only Node built-ins (fs, path, zlib). No native image deps needed.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');
fs.mkdirSync(ASSETS_DIR, { recursive: true });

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

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Signed distance to rounded box centered at (cx, cy)
function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

// Distance from point p to line segment ab
function distSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const t = clamp((apx * abx + apy * aby) / (abx * abx + aby * aby), 0, 1);
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function renderIconRGBA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.15 / size;
  const pad = 0.06;
  const hw = 0.5 - pad;
  const r = 0.22;

  // Checkmark control points in normalized [0, 1] coordinates
  const ax = 0.27, ay = 0.52;
  const bx = 0.43, by = 0.68;
  const cx = 0.74, cy = 0.34;
  const strokeHalf = 0.062;

  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const idx = (y * size + x) * 4;

      const dBox = sdRoundedBox(nx, ny, 0.5, 0.5, hw, hw, r);
      const boxAlpha = 1 - smoothstep(-aa, aa, dBox);
      if (boxAlpha <= 0.001) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Rich TickTick-inspired blue gradient (#5B8CFF -> #3662F4)
      const g = clamp(ny * 0.85 + nx * 0.15, 0, 1);
      let cr = Math.round(86 * (1 - g) + 49 * g);
      let cg = Math.round(138 * (1 - g) + 94 * g);
      let cb = Math.round(255 * (1 - g) + 242 * g);

      // Subtle inner ring highlight near top edge
      if (dBox > -0.025 && ny < 0.5) {
        const hl = (1 - smoothstep(-0.025, 0, dBox)) * 0.12;
        cr = Math.round(cr + (255 - cr) * hl);
        cg = Math.round(cg + (255 - cg) * hl);
        cb = Math.round(cb + (255 - cb) * hl);
      }

      // Crisp white checkmark
      const d1 = distSegment(nx, ny, ax, ay, bx, by);
      const d2 = distSegment(nx, ny, bx, by, cx, cy);
      const dCheck = Math.min(d1, d2) - strokeHalf;
      const checkAlpha = 1 - smoothstep(-aa * 1.1, aa * 1.1, dCheck);

      if (checkAlpha > 0) {
        cr = Math.round(cr * (1 - checkAlpha) + 255 * checkAlpha);
        cg = Math.round(cg * (1 - checkAlpha) + 255 * checkAlpha);
        cb = Math.round(cb * (1 - checkAlpha) + 255 * checkAlpha);
      }

      buf[idx] = cr;
      buf[idx + 1] = cg;
      buf[idx + 2] = cb;
      buf[idx + 3] = Math.round(boxAlpha * 255);
    }
  }
  return buf;
}

function encodeDIBEntry(size, rgba) {
  // Standard Win32 32-bit BGRA DIB (bottom-up rows + 1bpp AND mask) for 16/32/48px ICO entries
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);        // biSize
  header.writeInt32LE(size, 4);       // biWidth
  header.writeInt32LE(size * 2, 8);   // biHeight (XOR + AND mask)
  header.writeUInt16LE(1, 12);        // biPlanes
  header.writeUInt16LE(32, 14);       // biBitCount
  header.writeUInt32LE(0, 16);        // BI_RGB

  const xorBuf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4; // bottom-up
    const dstRow = y * size * 4;
    for (let x = 0; x < size; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 4;
      xorBuf[di] = rgba[si + 2];     // B
      xorBuf[di + 1] = rgba[si + 1]; // G
      xorBuf[di + 2] = rgba[si];     // R
      xorBuf[di + 3] = rgba[si + 3]; // A
    }
  }
  const maskStride = Math.ceil(size / 32) * 4;
  const andBuf = Buffer.alloc(maskStride * size); // 0 = opaque per alpha channel
  header.writeUInt32LE(xorBuf.length + andBuf.length, 20); // biSizeImage
  return Buffer.concat([header, xorBuf, andBuf]);
}

function encodeICO(entries) {
  // entries: [{ size, data }]
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;
  for (const e of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = e.size >= 256 ? 0 : e.size;
    dir[1] = e.size >= 256 ? 0 : e.size;
    dir[2] = 0; // palette
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4);  // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(e.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += e.data.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

function main() {
  const sizes = [16, 32, 48, 256];
  const rendered = sizes.map((size) => {
    const rgba = renderIconRGBA(size);
    return {
      size,
      rgba,
      pngBuffer: encodePNG(size, size, rgba),
      icoData: size >= 256 ? encodePNG(size, size, rgba) : encodeDIBEntry(size, rgba),
    };
  });

  const icon256 = rendered.find((p) => p.size === 256).pngBuffer;
  const icon32 = rendered.find((p) => p.size === 32).pngBuffer;
  const ico = encodeICO(rendered.map((p) => ({ size: p.size, data: p.icoData })));

  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.png'), icon256);
  fs.writeFileSync(path.join(ASSETS_DIR, 'tray-icon.png'), icon32);
  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), ico);
}

main();
