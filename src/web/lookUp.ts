import { parseBookId } from '../shared/ids.ts';
import { CODE_MESSAGES, parseCode } from '../shared/isbn.ts';

/** Where whatever was typed into a search box leads: straight to the book for an ISBN, otherwise to the search. */
export function lookUp(text: string): { path: string } | { problem: string } {
  const id = parseBookId(text);
  if (id?.kind === 'work') return { path: `/title/${id.value}` };
  if (id?.kind === 'author') return { path: `/authors/${id.value}` };
  const find = { path: `/find?q=${encodeURIComponent(text.trim())}` };
  // Two letters in a row means words, or a library number with its name in front.
  if (id || /[a-z]{2}/i.test(text.replace(/^\s*isbn/i, ''))) return find;
  const parsed = parseCode(text);
  if (parsed.ok) return { path: `/book/${parsed.isbn13}` };
  // "1984" and "11/22/63" are titles. Nine digits or more was meant as an ISBN, so say what is wrong with it.
  const digits = text.replace(/\D/g, '').length;
  return parsed.reason === 'format' && digits < 9 && text.trim().length >= 2 ? find : { problem: CODE_MESSAGES[parsed.reason] };
}
