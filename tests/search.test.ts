import { describe, expect, it } from 'vitest';
import { parseBookId } from '../src/shared/ids.ts';
import { lookUp } from '../src/web/lookUp.ts';

describe('parseBookId', () => {
  it('reads library and Open Library numbers however they are written', () => {
    expect(parseBookId('lccn 76-24202')).toEqual({ kind: 'lccn', value: '76024202' });
    expect(parseBookId('LCCN: 2001-012345')).toEqual({ kind: 'lccn', value: '2001012345' });
    expect(parseBookId('lccn n 79021164 /AC')).toEqual({ kind: 'lccn', value: 'n79021164' });
    expect(parseBookId('oclc 2798491')).toEqual({ kind: 'oclc', value: '2798491' });
    expect(parseBookId('ocm02798491')).toEqual({ kind: 'oclc', value: '2798491' });
    expect(parseBookId('(OCoLC)2798491')).toEqual({ kind: 'oclc', value: '2798491' });
    expect(parseBookId(' ol28768855m ')).toEqual({ kind: 'edition', value: 'OL28768855M' });
    expect(parseBookId('OLID: OL81633W')).toEqual({ kind: 'work', value: 'OL81633W' });
    expect(parseBookId('OL19981A')).toEqual({ kind: 'author', value: 'OL19981A' });
  });
  it('leaves ISBNs, bare numbers and ordinary words alone', () => {
    for (const text of ['9780307743657', '2798491', 'On 1984', 'lccn', 'lccn abc', 'oclc twelve', 'old man and the sea', '']) {
      expect(parseBookId(text), text).toBeNull();
    }
  });
});

describe('lookUp', () => {
  it('opens the book for an ISBN in any form', () => {
    expect(lookUp('0-307-74365-9')).toEqual({ path: '/book/9780307743657' });
    expect(lookUp('ISBN 9780307743657')).toEqual({ path: '/book/9780307743657' });
  });
  it('searches for words, short numbers that are titles, and library numbers', () => {
    expect(lookUp(' the shining ')).toEqual({ path: '/find?q=the%20shining' });
    expect(lookUp('1984')).toEqual({ path: '/find?q=1984' });
    expect(lookUp('11/22/63')).toEqual({ path: '/find?q=11%2F22%2F63' });
    expect(lookUp('lccn 76-24202')).toEqual({ path: '/find?q=lccn%2076-24202' });
  });
  it('goes straight to a title or an author by its Open Library ID', () => {
    expect(lookUp('OL81633W')).toEqual({ path: '/title/OL81633W' });
    expect(lookUp('ol19981a')).toEqual({ path: '/authors/OL19981A' });
  });
  it('explains a mistyped ISBN or a store barcode instead of searching for it', () => {
    expect(lookUp('9780307743658')).toMatchObject({ problem: expect.stringMatching(/digits is off/) });
    expect(lookUp('071831004957')).toMatchObject({ problem: expect.stringMatching(/store barcode/) });
    expect(lookUp('')).toMatchObject({ problem: expect.stringMatching(/Scan a barcode/) });
  });
});
