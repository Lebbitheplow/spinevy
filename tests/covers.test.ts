import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoverService } from '../src/server/covers/service.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5]);
const image = () => new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
/** Accepts the connection and never answers, as Open Library's cover host sometimes does. */
const silence = (init?: RequestInit) => new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); });
const ID = 15202648;
let dir = '';
beforeEach(() => { dir = join(mkdtempSync(join(tmpdir(), 'spinevy-covers-')), 'covers'); });
afterEach(() => { rmSync(join(dir, '..'), { recursive: true, force: true }); });
const make = (answer: (url: string, init?: RequestInit) => Response | Promise<Response>, more = {}) => {
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => answer(String(url), init));
  return { fetcher, covers: new CoverService({ dir, fetcher: fetcher as unknown as typeof fetch, hedgeMs: 10, timeoutMs: 60, ...more }) };
};

describe('CoverService', () => {
  it('downloads a cover once, even when asked twice at the same moment, and keeps it across restarts', async () => {
    const { covers, fetcher } = make(image);
    const [a, b] = await Promise.all([covers.get(ID, 'M'), covers.get(ID, 'M')]);
    expect(a).toEqual({ kind: 'found', image: JPEG });
    expect(b).toEqual(a);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const restarted = make(() => { throw new Error('should not be asked'); });
    expect(await restarted.covers.get(ID, 'M')).toEqual(a);
  });
  it('falls back to archive.org when Open Library never answers, and goes there first from then on', async () => {
    const { covers, fetcher } = make((url, init) => (url.includes('archive.org') ? image() : silence(init)));
    expect((await covers.get(ID, 'L')).kind).toBe('found');
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      `https://covers.openlibrary.org/b/id/${ID}-L.jpg?default=false`,
      `https://archive.org/download/l_covers_0015/l_covers_0015_20.zip/00${ID}-L.jpg`,
    ]);
    fetcher.mockClear();
    expect((await covers.get(ID + 1, 'M')).kind).toBe('found');
    expect(String(fetcher.mock.calls[0]![0])).toContain('archive.org');
  });
  it('remembers that a picture does not exist, but not that nobody answered', async () => {
    const missing = make(() => new Response('', { status: 404 }));
    expect((await missing.covers.get(ID, 'M')).kind).toBe('missing');
    missing.fetcher.mockClear();
    expect((await missing.covers.get(ID, 'M')).kind).toBe('missing');
    expect(missing.fetcher).not.toHaveBeenCalled();
    const down = make((_, init) => silence(init));
    expect((await down.covers.get(42, 'M')).kind).toBe('unavailable');
    expect((await down.covers.get(42, 'M')).kind).toBe('unavailable');
    expect(down.fetcher).toHaveBeenCalledTimes(2);
  });
  it('refuses anything that is not a picture', async () => {
    const { covers } = make(() => new Response('<html>hello</html>', { headers: { 'Content-Type': 'image/jpeg' } }));
    expect((await covers.get(42, 'M')).kind).toBe('missing');
    expect(existsSync(dir)).toBe(false);
  });
  it('stays within its space', async () => {
    const { covers } = make(image, { maxBytes: JPEG.length * 5 });
    for (let id = 1; id <= 12; id++) await covers.get(id, 'M');
    expect(readdirSync(dir).length).toBeLessThanOrEqual(5);
  });
  it('only fetches covers it recognises ahead of time', () => {
    const { covers, fetcher } = make(image);
    covers.warm(null); covers.warm('https://example.com/b/id/1-M.jpg'); covers.warm('http://192.168.1.1/admin');
    expect(fetcher).not.toHaveBeenCalled();
  });
});
