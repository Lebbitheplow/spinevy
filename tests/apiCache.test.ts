import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCache } from '../src/server/cache/apiCache.ts';
import { Pace, Rest } from '../src/server/cache/pace.ts';
import { openDatabase, type Db } from '../src/server/db/database.ts';
import { Memo } from '../src/server/db/memo.ts';
import { UpstreamError } from '../src/server/http.ts';

const DAY = 86_400_000;
let db: Db;
let now = 0;
let cache: ApiCache;
beforeEach(() => { db = openDatabase(':memory:'); now = 1_000_000 * DAY; cache = new ApiCache(db, () => now); });
const settled = () => new Promise((r) => setTimeout(r, 0));

describe('ApiCache', () => {
  it('asks once a week, shares one request between callers, and survives a restart', async () => {
    const ask = vi.fn(async () => ['a']);
    expect(await Promise.all([cache.get('k', ask), cache.get('k', ask)])).toEqual([['a'], ['a']]);
    now += 6 * DAY;
    expect(await new ApiCache(db, () => now).get('k', ask)).toEqual(['a']);
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('hands over an older answer at once and refreshes it behind the scenes', async () => {
    await cache.get('k', async () => ['old']);
    now += 8 * DAY;
    let finish = (_: string[]) => {};
    expect(await cache.get('k', () => new Promise<string[]>((r) => { finish = r; }))).toEqual(['old']);
    finish(['new']); await settled();
    expect(await cache.get('k', async () => { throw new Error('no need'); })).toEqual(['new']);
  });
  it('keeps serving an older answer while the service is down', async () => {
    await cache.get('k', async () => ['old']);
    now += 30 * DAY;
    expect(await cache.get('k', async () => { throw new UpstreamError('down'); })).toEqual(['old']);
    await settled();
    now += 90 * DAY;
    await expect(cache.get('k', async () => { throw new UpstreamError('down'); })).rejects.toThrow('down');
  });
  it('asks again the next day when nothing was found, and never remembers a failure', async () => {
    await expect(cache.get('k', async () => { throw new UpstreamError('down'); })).rejects.toThrow('down');
    expect(await cache.get('k', async () => [] as string[])).toEqual([]);
    now += 2 * DAY;
    expect(await cache.get('k', async () => ['found'])).toEqual(['found']);
  });
});

describe('Pace and Rest', () => {
  it('runs one at a time and stops asking after a rate limit', async () => {
    const pace = new Pace(0, new Rest(DAY, () => now));
    let running = 0, most = 0;
    const work = async () => { most = Math.max(most, ++running); await settled(); running--; };
    await Promise.all([pace.run(work), pace.run(work), pace.run(work)]);
    expect(most).toBe(1);
    await expect(pace.run(async () => { throw new UpstreamError('limit', 429); })).rejects.toThrow('limit');
    const next = vi.fn(work);
    await expect(pace.run(next)).rejects.toMatchObject({ status: 429 });
    expect(next).not.toHaveBeenCalled();
    now += 2 * DAY;
    await pace.run(next);
    expect(next).toHaveBeenCalledOnce();
  });
});

describe('Memo', () => {
  it('keeps an answer until anything in the database changes', () => {
    const memo = new Memo(db);
    const work = vi.fn(() => 1);
    memo.get('k', work); memo.get('k', work);
    expect(work).toHaveBeenCalledTimes(1);
    db.prepare('INSERT INTO authors (key, name, sort_name) VALUES (?,?,?)').run('OL1A', 'A', 'a');
    memo.get('k', work);
    expect(work).toHaveBeenCalledTimes(2);
  });
});
