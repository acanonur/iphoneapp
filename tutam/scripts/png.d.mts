export interface PngInfo {
  width: number;
  height: number;
  /** Bits per channel. */
  depth: number;
  /** 0 grey, 2 RGB, 3 palette, 4 grey with alpha, 6 RGBA. */
  colorType: number;
  interlace: number;
}

/** Basic facts about a PNG, or null if the bytes are not one. */
export function pngInfo(png: Buffer): PngInfo | null;

/** The same picture without an alpha channel, or null when there is nothing to do or the format is not handled. */
export function removeAlpha(png: Buffer): Buffer | null;
