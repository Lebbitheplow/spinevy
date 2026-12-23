import { expect, it } from 'vitest';
import { ScanBuffer } from '../src/web/scanBuffer.ts';

const type = (buffer: ScanBuffer, text: string, gap: number, from = 0): number => {
  [...text].forEach((key, i) => buffer.push(key, from + i * gap));
  return from + (text.length - 1) * gap;
};

it('takes a fast burst as a scan', () => {
  const buffer = new ScanBuffer();
  const end = type(buffer, '9780307743657', 12);
  expect(buffer.take(end + 12)).toBe('9780307743657');
  expect(buffer.take(end + 13)).toBeNull();
});
it('ignores digits typed by hand', () => {
  const buffer = new ScanBuffer();
  expect(buffer.take(type(buffer, '9780307743657', 120) + 120)).toBeNull();
});
it('ignores short bursts and keeps back-to-back scans apart', () => {
  const buffer = new ScanBuffer();
  expect(buffer.take(type(buffer, '1986', 10))).toBeNull();
  type(buffer, '9780307743657', 10);
  expect(buffer.take(type(buffer, '9780451169518', 10, 1000))).toBe('9780451169518');
});
