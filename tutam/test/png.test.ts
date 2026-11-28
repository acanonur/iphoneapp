import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pngInfo, removeAlpha } from '../scripts/png.mjs';

// --- A small PNG encoder and decoder, written apart from the code under test, so
// --- that the tests compare against pixels they know rather than against its own logic.

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc(buffer: Buffer): number {
  let c = ~0;
  for (const byte of buffer) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([length, body, sum]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Encodes pixels (`channels` bytes each), using filter `y % 5` on row y so every filter type is used. */
function encode(
  width: number,
  height: number,
  channels: number,
  pixels: Buffer,
  options: { colorType: number; depth?: number; interlace?: number; extra?: Buffer[] },
): Buffer {
  const stride = width * channels;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const type = y % 5;
    const row = Buffer.alloc(stride + 1);
    row[0] = type;
    for (let x = 0; x < stride; x += 1) {
      const at = (yy: number, xx: number) => (yy < 0 || xx < 0 ? 0 : (pixels[yy * stride + xx] as number));
      const [left, up, upLeft] = [at(y, x - channels), at(y - 1, x), at(y - 1, x - channels)];
      const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][type] as number;
      row[x + 1] = ((pixels[y * stride + x] as number) - predicted) & 255;
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = options.depth ?? 8;
  header[9] = options.colorType;
  header[12] = options.interlace ?? 0;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    ...(options.extra ?? []),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Decoded {
  width: number;
  height: number;
  colorType: number;
  channels: number;
  pixels: Buffer;
  chunkTypes: string[];
  checksumsOk: boolean;
}

function decode(png: Buffer): Decoded {
  let offset = 8;
  const idat: Buffer[] = [];
  const chunkTypes: string[] = [];
  let checksumsOk = true;
  let header: Buffer = Buffer.alloc(0);
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (png.readUInt32BE(offset + 8 + length) !== crc(png.subarray(offset + 4, offset + 8 + length))) checksumsOk = false;
    chunkTypes.push(type);
    if (type === 'IHDR') header = data;
    if (type === 'IDAT') idat.push(data);
    offset += 12 + length;
  }
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const colorType = header[9] as number;
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const type = raw[y * (stride + 1)] as number;
    for (let x = 0; x < stride; x += 1) {
      const at = (yy: number, xx: number) => (yy < 0 || xx < 0 ? 0 : (pixels[yy * stride + xx] as number));
      const [left, up, upLeft] = [at(y, x - channels), at(y - 1, x), at(y - 1, x - channels)];
      const add = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][type] as number;
      pixels[y * stride + x] = ((raw[y * (stride + 1) + 1 + x] as number) + add) & 255;
    }
  }
  return { width, height, colorType, channels, pixels, chunkTypes, checksumsOk };
}

/** A picture with gradients and some noise, so that every filter has something to do. */
function picture(width: number, height: number, alpha: (x: number, y: number) => number): Buffer {
  const out = Buffer.alloc(width * height * 4);
  let seed = 12345;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const i = (y * width + x) * 4;
      out[i] = (x * 7 + y * 3 + (seed & 15)) & 255;
      out[i + 1] = (y * 11 + (seed >> 4)) & 255;
      out[i + 2] = (x * 5 + y * 13) & 255;
      out[i + 3] = alpha(x, y);
    }
  }
  return out;
}

/** What each pixel should become: its colour laid over white. */
function overWhite(rgba: Buffer): Buffer {
  const out = Buffer.alloc((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3] as number;
    for (let c = 0; c < 3; c += 1) out[j + c] = Math.round(((rgba[i + c] as number) * a + 255 * (255 - a)) / 255);
  }
  return out;
}

describe('removeAlpha', () => {
  it('encodes and decodes the test pictures faithfully (the test tools themselves)', () => {
    const rgba = picture(13, 11, () => 255);
    const decoded = decode(encode(13, 11, 4, rgba, { colorType: 6 }));
    expect(decoded.pixels.equals(rgba)).toBe(true);
  });

  it('drops the alpha channel and keeps every pixel, whichever row filters the file used', () => {
    const rgba = picture(37, 23, () => 255); // 23 rows: every one of the five filters is used several times
    const result = removeAlpha(encode(37, 23, 4, rgba, { colorType: 6 }));
    expect(result).not.toBeNull();
    const decoded = decode(result as Buffer);
    expect(decoded.colorType).toBe(2);
    expect([decoded.width, decoded.height]).toEqual([37, 23]);
    expect(decoded.pixels.equals(overWhite(rgba))).toBe(true);
    expect(decoded.checksumsOk).toBe(true);
  });

  it('lays see-through pixels over white', () => {
    const rgba = picture(16, 16, (x, y) => (x < 4 ? 0 : x < 8 ? 128 : y < 4 ? 40 : 255));
    const decoded = decode(removeAlpha(encode(16, 16, 4, rgba, { colorType: 6 })) as Buffer);
    expect(decoded.pixels.equals(overWhite(rgba))).toBe(true);
    // A fully transparent pixel is white, and an opaque one is untouched.
    expect([...decoded.pixels.subarray(0, 3)]).toEqual([255, 255, 255]);
    const opaque = (10 * 16 + 12) * 4;
    expect([...decoded.pixels.subarray((10 * 16 + 12) * 3, (10 * 16 + 12) * 3 + 3)]).toEqual([...rgba.subarray(opaque, opaque + 3)]);
  });

  it('keeps colour-profile chunks, before the image data, and drops the others', () => {
    const rgba = picture(8, 8, () => 255);
    const extra = [
      chunk('iCCP', Buffer.from('profile')),
      chunk('pHYs', Buffer.from([0, 0, 11, 19, 0, 0, 11, 19, 1])),
      chunk('tEXt', Buffer.from('Comment\0hello')),
      chunk('tRNS', Buffer.from([0, 0])),
    ];
    const decoded = decode(removeAlpha(encode(8, 8, 4, rgba, { colorType: 6, extra })) as Buffer);
    expect(decoded.chunkTypes).toEqual(['IHDR', 'iCCP', 'pHYs', 'IDAT', 'IEND']);
    expect(decoded.checksumsOk).toBe(true);
  });

  it('leaves pictures that already have no alpha alone', () => {
    const rgb = Buffer.alloc(8 * 8 * 3, 90);
    expect(removeAlpha(encode(8, 8, 3, rgb, { colorType: 2 }))).toBeNull();
  });

  it('leaves formats it does not handle alone', () => {
    const rgba = picture(8, 8, () => 255);
    expect(removeAlpha(encode(8, 8, 4, rgba, { colorType: 6, depth: 16 }))).toBeNull();
    expect(removeAlpha(encode(8, 8, 4, rgba, { colorType: 6, interlace: 1 }))).toBeNull();
    expect(removeAlpha(Buffer.from('not a png at all'))).toBeNull();
    const whole = encode(8, 8, 4, rgba, { colorType: 6 });
    expect(removeAlpha(whole.subarray(0, whole.length - 40))).toBeNull(); // cut short
  });

  it('reads basic facts about a PNG', () => {
    expect(pngInfo(encode(5, 7, 4, picture(5, 7, () => 255), { colorType: 6 }))).toEqual({
      width: 5,
      height: 7,
      depth: 8,
      colorType: 6,
      interlace: 0,
    });
    expect(pngInfo(Buffer.from('nope'))).toBeNull();
  });

  it('handles a real RGBA file from the repo: the same picture, now without alpha', () => {
    const original = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'splash-icon.png'));
    expect(pngInfo(original)?.colorType).toBe(6);
    const stripped = removeAlpha(original);
    expect(stripped).not.toBeNull();
    expect(pngInfo(stripped as Buffer)?.colorType).toBe(2);
    const before = decode(original);
    const after = decode(stripped as Buffer);
    expect([after.width, after.height]).toEqual([before.width, before.height]);
    expect(after.pixels.equals(overWhite(before.pixels))).toBe(true);
    expect(after.checksumsOk).toBe(true);
  });
});
