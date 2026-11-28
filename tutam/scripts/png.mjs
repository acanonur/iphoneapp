/**
 * Removes the alpha channel from a PNG. App Store Connect says screenshots
 * "can't include alpha channels or transparencies", and the Simulator writes
 * 8-bit RGBA PNGs even when every pixel is opaque.
 *
 * It handles what the Simulator writes: 8-bit RGBA, not interlaced. Anything
 * else is left alone (the functions return null). Pixels are composited onto
 * white, so a screenshot that was fully opaque comes out pixel for pixel the same.
 * Colour-profile chunks are kept, so the colours do not shift.
 */

import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Chunks that describe the colours and stay true once the alpha is gone. */
const KEEP = new Set(['cHRM', 'gAMA', 'iCCP', 'sRGB', 'pHYs']);

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** The chunks of a PNG, or null if this is not one. */
function readChunks(png) {
  if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) return null;
  const chunks = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    if (offset + 12 + length > png.length) return null;
    const type = png.toString('latin1', offset + 4, offset + 8);
    chunks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return chunks;
}

/** Width, height, bit depth, colour type (6 is RGBA, 2 is RGB) and interlacing; null if not a PNG. */
export function pngInfo(png) {
  const header = readChunks(png)?.[0];
  if (!header || header.type !== 'IHDR' || header.data.length !== 13) return null;
  return {
    width: header.data.readUInt32BE(0),
    height: header.data.readUInt32BE(4),
    depth: header.data[8],
    colorType: header.data[9],
    interlace: header.data[12],
  };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Undoes PNG's row filters. `bpp` is bytes per pixel. Null if the data is the wrong size or uses an unknown filter. */
function unfilter(raw, width, height, bpp) {
  const stride = width * bpp;
  if (raw.length !== height * (stride + 1)) return null;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const type = raw[y * (stride + 1)];
    const source = y * (stride + 1) + 1;
    const row = y * stride;
    const above = row - stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bpp ? out[row + x - bpp] : 0;
      const up = y > 0 ? out[above + x] : 0;
      const upLeft = y > 0 && x >= bpp ? out[above + x - bpp] : 0;
      let value = raw[source + x];
      if (type === 1) value += left;
      else if (type === 2) value += up;
      else if (type === 3) value += (left + up) >> 1;
      else if (type === 4) value += paeth(left, up, upLeft);
      else if (type !== 0) return null;
      out[row + x] = value & 255;
    }
  }
  return out;
}

/** Filters 8-bit RGB rows, choosing for each row the filter that leaves the smallest numbers. */
function filterRows(rgb, width, height) {
  const bpp = 3;
  const stride = width * bpp;
  const out = Buffer.alloc(height * (stride + 1));
  const tries = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  const cost = (v) => (v < 128 ? v : 256 - v);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    const above = row - stride;
    const scores = [0, 0, 0, 0, 0];
    for (let x = 0; x < stride; x += 1) {
      const current = rgb[row + x];
      const left = x >= bpp ? rgb[row + x - bpp] : 0;
      const up = y > 0 ? rgb[above + x] : 0;
      const upLeft = y > 0 && x >= bpp ? rgb[above + x - bpp] : 0;
      const v0 = current;
      const v1 = (current - left) & 255;
      const v2 = (current - up) & 255;
      const v3 = (current - ((left + up) >> 1)) & 255;
      const v4 = (current - paeth(left, up, upLeft)) & 255;
      tries[0][x] = v0;
      tries[1][x] = v1;
      tries[2][x] = v2;
      tries[3][x] = v3;
      tries[4][x] = v4;
      scores[0] += cost(v0);
      scores[1] += cost(v1);
      scores[2] += cost(v2);
      scores[3] += cost(v3);
      scores[4] += cost(v4);
    }
    let best = 0;
    for (let f = 1; f < 5; f += 1) if (scores[f] < scores[best]) best = f;
    const offset = y * (stride + 1);
    out[offset] = best;
    tries[best].copy(out, offset + 1);
  }
  return out;
}

/**
 * The same picture as RGB, without an alpha channel. Null when there is nothing
 * to do or it is not the plain 8-bit RGBA the Simulator writes.
 */
export function removeAlpha(png) {
  const chunks = readChunks(png);
  const info = pngInfo(png);
  if (!chunks || !info) return null;
  const { width, height, depth, colorType, interlace } = info;
  if (colorType !== 6 || depth !== 8 || interlace !== 0 || width === 0 || height === 0) return null;

  const compressed = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  if (compressed.length === 0) return null;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(compressed));
  } catch {
    return null;
  }
  const rgba = unfilter(raw, width, height, 4);
  if (!rgba) return null;

  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const alpha = rgba[i + 3];
    if (alpha === 255) {
      rgb[j] = rgba[i];
      rgb[j + 1] = rgba[i + 1];
      rgb[j + 2] = rgba[i + 2];
    } else {
      // Onto white.
      rgb[j] = Math.round((rgba[i] * alpha + 255 * (255 - alpha)) / 255);
      rgb[j + 1] = Math.round((rgba[i + 1] * alpha + 255 * (255 - alpha)) / 255);
      rgb[j + 2] = Math.round((rgba[i + 2] * alpha + 255 * (255 - alpha)) / 255);
    }
  }

  const header = Buffer.from(chunks[0].data);
  header[9] = 2; // colour type 2: RGB
  const kept = [];
  for (const c of chunks.slice(1)) {
    if (c.type === 'IDAT') break; // colour chunks must come before the image data
    if (KEEP.has(c.type)) kept.push(chunk(c.type, c.data));
  }
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    ...kept,
    chunk('IDAT', deflateSync(filterRows(rgb, width, height), { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
