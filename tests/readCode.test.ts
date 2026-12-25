import { expect, it, vi } from 'vitest';
import { makeReader } from '../src/web/readCode.ts';

const ISBN = '9780307743657';
const STORE = '012345678905';
const frame = {} as ImageBitmapSource;
const sees = (...codes: string[]) => ({ detect: vi.fn(async () => codes.map((rawValue) => ({ rawValue }))) });
const broken = () => ({ detect: vi.fn(async () => { throw new Error('unavailable'); }) });

it('takes the phone reader at its word when it finds an ISBN', async () => {
  const bundled = sees();
  expect(await makeReader(async () => sees(STORE, ISBN), async () => bundled)(frame)).toBe(ISBN);
  expect(bundled.detect).not.toHaveBeenCalled();
});
it('uses the bundled reader when the phone has none or misses the code', async () => {
  expect(await makeReader(async () => null, async () => sees(ISBN))(frame)).toBe(ISBN);
  const read = makeReader(async () => sees(), async () => sees(ISBN));
  await read(frame);
  expect(await read(frame)).toBe(ISBN);
});
it('gives up on a phone reader that keeps failing or never answers', async () => {
  const phone = broken();
  const read = makeReader(async () => phone, async () => sees(ISBN));
  for (let i = 0; i < 5; i++) expect(await read(frame)).toBe(ISBN);
  expect(phone.detect).toHaveBeenCalledTimes(3);
  const silent = { detect: () => new Promise<never>(() => {}) };
  expect(await makeReader(async () => silent, async () => sees(ISBN), 5)(frame)).toBe(ISBN);
});
it('works without the bundled reader when the phone has its own', async () => {
  const fails = async () => { throw new Error('offline'); };
  expect(await makeReader(async () => sees(), fails)(frame)).toBeNull();
});
it('says so when no reader works, and tries loading again', async () => {
  const load = vi.fn(async () => sees(ISBN)).mockRejectedValueOnce(new Error('offline'));
  const read = makeReader(async () => null, load);
  await expect(read(frame)).rejects.toThrow('offline');
  expect(await read(frame)).toBe(ISBN);
});
