import { expect, it } from 'vitest';
import { sortName, sortTitle } from '../src/server/catalog/names.ts';

it.each([
  ['Stephen King', 'king, stephen'], ['Ursula K. Le Guin', 'le guin, ursula k.'], ['Kurt Vonnegut Jr.', 'vonnegut, kurt jr.'],
  ['Vincent van Gogh', 'van gogh, vincent'], ['Homer', 'homer'], ['King, Stephen', 'king, stephen'], ['', ''],
])('files %s', (name, want) => expect(sortName(name)).toBe(want));

it.each([['The Shining', 'shining'], ['‘Salem’s Lot', 'salem’s lot'], ['A', 'a'], ['It', 'it']])(
  'files %s', (title, want) => expect(sortTitle(title)).toBe(want));
