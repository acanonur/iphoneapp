/**
 * Text from pages that are not in UTF-8. Hardly any are left, but the old ones
 * among the Turkish and German recipe sites are, and "Şekerpare" should not
 * arrive as "�ekerpare".
 */

/** 0x80 to 0x9F in windows-1252, where ISO 8859-1 has only control characters. */
const WINDOWS = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';
/** The six places where the Turkish tables (ISO 8859-9, windows-1254) differ from the western ones. */
const TURKISH: Readonly<Record<number, string>> = { 0xd0: 'Ğ', 0xdd: 'İ', 0xde: 'Ş', 0xf0: 'ğ', 0xfd: 'ı', 0xfe: 'ş' };

/** The single-byte encoding a header or a page names, or null for UTF-8 and everything the app does not know. */
export function singleByte(charset: string | undefined): 'turkish' | 'western' | null {
  if (!charset) return null;
  if (/^(?:iso-?8859-?9|latin-?5|windows-1254|cp-?1254|x-cp1254)$/i.test(charset)) return 'turkish';
  if (/^(?:iso-?8859-?1|iso-?8859-?15|latin-?1|windows-1252|cp-?1252|us-ascii)$/i.test(charset)) return 'western';
  return null;
}

export function decodeSingleByte(bytes: Uint8Array, table: 'turkish' | 'western'): string {
  const pieces: string[] = [];
  let piece = '';
  for (const byte of bytes) {
    piece +=
      byte >= 0x80 && byte <= 0x9f
        ? WINDOWS[byte - 0x80]!
        : ((table === 'turkish' ? TURKISH[byte] : undefined) ?? String.fromCharCode(byte));
    if (piece.length >= 4096) {
      pieces.push(piece);
      piece = '';
    }
  }
  return pieces.join('') + piece;
}
