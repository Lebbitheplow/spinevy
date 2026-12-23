export type CodeResult =
  | { ok: true; isbn13: string }
  | { ok: false; reason: 'empty' | 'upc' | 'checksum' | 'format' };

function check13(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

function validIsbn10(code: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (code[i] === 'X' ? 10 : Number(code[i])) * (10 - i);
  return sum % 11 === 0;
}

/** Accepts ISBN-13, ISBN-10 or a pre-1970 nine-digit SBN, with or without punctuation. */
export function parseCode(raw: string): CodeResult {
  const code = raw.replace(/[\s\-–—.]/g, '').replace(/^isbn(1[03])?:?/i, '').toUpperCase();
  if (!code) return { ok: false, reason: 'empty' };
  // Some scanners append the 2- or 5-digit price add-on printed beside the main barcode.
  const main = /^97[89]\d{12}$|^97[89]\d{15}$/.test(code) ? code.slice(0, 13) : code;
  if (/^97[89]\d{10}$/.test(main)) {
    return check13(main.slice(0, 12)) === main[12]
      ? { ok: true, isbn13: main }
      : { ok: false, reason: 'checksum' };
  }
  const ten = /^\d{8}[\dX]$/.test(main) ? `0${main}` : main;
  if (/^\d{9}[\dX]$/.test(ten)) {
    if (!validIsbn10(ten)) return { ok: false, reason: 'checksum' };
    const body = `978${ten.slice(0, 9)}`;
    return { ok: true, isbn13: body + check13(body) };
  }
  if (/^\d{12,13}$/.test(main)) return { ok: false, reason: 'upc' };
  return { ok: false, reason: 'format' };
}

export function toIsbn10(isbn13: string): string | null {
  if (!isbn13.startsWith('978')) return null;
  const body = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(body[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return body + (check === 10 ? 'X' : String(check));
}

export const CODE_MESSAGES: Record<Exclude<CodeResult, { ok: true }>['reason'], string> = {
  empty: 'Scan a barcode or type an ISBN.',
  upc: 'That is a store barcode, not an ISBN. On older paperbacks the ISBN is inside the front cover or on the copyright page.',
  checksum: 'One of those digits is off. Check the ISBN and try again.',
  format: 'That is not an ISBN. Look for 10 or 13 digits near the barcode or on the copyright page.',
};
