import { describe, expect, it } from 'vitest';
import { parseCode, toIsbn10 } from '../src/shared/isbn.ts';

describe('parseCode', () => {
  it.each([
    ['9780307743657', '9780307743657'], ['978-0-307-74365-7', '9780307743657'], ['ISBN: 0307743659', '9780307743657'],
    ['080442957X', '9780804429573'], ['080442957x', '9780804429573'], ['306406152', '9780306406157'],
    ['978030774365751699', '9780307743657'],
  ])('%s', (raw, want) => {
    const got = parseCode(raw);
    expect(got.ok ? got.isbn13 : null).toBe(want);
  });
  it('reads a nine-digit SBN as an ISBN with a leading zero', () => {
    expect(parseCode('306406153')).toEqual({ ok: false, reason: 'checksum' });
    expect(parseCode('306406152')).toEqual(parseCode('0306406152'));
  });
  it('explains why a code was refused', () => {
    expect(parseCode('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseCode('9780307743658')).toEqual({ ok: false, reason: 'checksum' });
    expect(parseCode('071831004957')).toEqual({ ok: false, reason: 'upc' });
    expect(parseCode('hello')).toEqual({ ok: false, reason: 'format' });
  });
  it('round-trips to ISBN-10', () => {
    expect(toIsbn10('9780307743657')).toBe('0307743659');
    expect(toIsbn10('9780804429573')).toBe('080442957X');
    expect(toIsbn10('9791234567896')).toBeNull();
  });
});
