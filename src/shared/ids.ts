/** Numbers other than an ISBN that name a book: what libraries and Open Library file it under. */
export interface BookId { kind: 'lccn' | 'oclc' | 'edition' | 'work' | 'author'; value: string }

const OPEN_LIBRARY = { M: 'edition', W: 'work', A: 'author' } as const;

/**
 * Reads "lccn 76-24202", "oclc 2798491", "ocm02798491" or an Open Library ID such as OL81633W.
 * A bare number is never taken for one of these: it is far more likely an ISBN or a title like "1984".
 */
export function parseBookId(raw: string): BookId | null {
  const text = raw.trim();
  const ol = /^(?:olid[:\s]*)?(OL\d{1,12}([MWA]))$/i.exec(text);
  if (ol) return { kind: OPEN_LIBRARY[ol[2]!.toUpperCase() as keyof typeof OPEN_LIBRARY], value: ol[1]!.toUpperCase() };

  const lccn = /^lccn[:\s#]*(\S.*)$/i.exec(text);
  if (lccn) {
    // The Library of Congress's own rule: no spaces, nothing after a slash, and the part after the hyphen is six digits.
    const [head = '', serial] = lccn[1]!.replace(/\s+/g, '').replace(/\/.*$/, '').toLowerCase().split('-');
    const value = serial === undefined ? head : head + serial.padStart(6, '0');
    return /^[a-z]{0,3}\d{8,10}$/.test(value) ? { kind: 'lccn', value } : null;
  }

  const oclc = /^(?:oclc[:\s#]*|\(ocolc\)\s*|ocm|ocn|on)(\d{1,14})$/i.exec(text);
  if (oclc) return { kind: 'oclc', value: oclc[1]!.replace(/^0+(?=\d)/, '') };
  return null;
}
