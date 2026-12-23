import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compose } from '../src/server/compose.ts';
import type { Item, Recommendations, SearchResults } from '../src/shared/types.ts';
import { json } from './fixtures.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
let system: ReturnType<typeof compose>;
let fetcher: ReturnType<typeof vi.fn>;
let dir = '';
let cookie = '';

const upstream = (url: string): Response => {
  if (/\/b\/id\/(\d+)-/.test(url)) return url.includes('/404-') ? json({}, 404) : new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
  if (url.includes('/search.json')) return json({ docs: [{ key: '/works/OL1W', title: 'Dune', author_key: ['OL79034A'], author_name: ['Frank Herbert'], edition_count: 9 }] });
  return json({}, 404);
};
const request = (path: string, init: RequestInit = {}) =>
  system.app.request(path, { ...init, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...init.headers } });
const add = async (item: object) => {
  const res = await request('/api/items', { method: 'POST', body: JSON.stringify({ workKey: 'OL1W', title: 'Dune', authorKey: 'OL79034A', authorName: 'Frank Herbert', status: 'have', ...item }) });
  expect(res.status).toBeLessThan(300);
  return await res.json() as Item;
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'spinevy-routes-'));
  fetcher = vi.fn(async (url: string | URL | Request) => upstream(String(url)));
  system = compose({
    host: '', port: 1, dbPath: ':memory:', coverDir: join(dir, 'covers'), demo: false, ebay: null,
    booksrunKey: null, googleBooksKey: null, publicUrl: null, trustedProxy: null,
  }, () => '10.0.0.1', fetcher as unknown as typeof fetch);
  const { token } = await system.accounts.accept(system.accounts.setupLink()!, 'tester', 'correct horse');
  cookie = `spinevy=${token}`;
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('covers', () => {
  it('serves a picture that browsers may keep, but not to strangers', async () => {
    const res = await request('/api/covers/123/M');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    expect((await request('/api/covers/123/M', { headers: { Cookie: '' } })).status).toBe(401);
  });
  it('does not let a missing cover be kept, and refuses anything but a number and a known size', async () => {
    const missing = await request('/api/covers/404/M');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toContain('no-store');
    for (const path of ['/api/covers/..%2Fspinevy.db/M', '/api/covers/12/XL', '/api/covers/abc/M']) expect((await request(path)).status).toBe(404);
  });
});

describe('places', () => {
  it('suggests where books are already kept, the busiest first', async () => {
    await add({ location: 'Attic' });
    await add({ location: 'Office' });
    await add({ location: 'Office' });
    expect(await (await request('/api/items/places')).json()).toEqual(['Office', 'Attic']);
  });
});

describe('search', () => {
  it('knows which copy to take back, straight after a change, without asking Open Library again', async () => {
    const find = async () => (await (await request('/api/search?q=dune')).json() as SearchResults).works[0];
    expect(await find()).toMatchObject({ state: null });
    const asked = fetcher.mock.calls.length;
    const item = await add({ status: 'want' });
    expect(await find()).toMatchObject({ state: 'want', itemId: item.id, copies: 0 });
    await request(`/api/items/${item.id}`, { method: 'DELETE' });
    expect(await find()).toMatchObject({ state: null });
    expect(fetcher.mock.calls.slice(asked).filter(([url]) => String(url).includes('/search.json?q=dune'))).toEqual([]);
  });
});

describe('recommendations', () => {
  const ask = (query = '') => request(`/api/recommendations${query}`);
  it('has nothing to go on without a library', async () => {
    expect(await (await ask()).json() as Recommendations).toMatchObject({ state: 'empty', picks: [] });
  });
  it('answers at once while the first list is still being made', async () => {
    await add({});
    expect(await (await ask()).json() as Recommendations).toMatchObject({ state: 'building' });
  });
  it('refuses a shuffle that is not a number', async () => { expect((await ask('?shuffle=abc')).status).toBe(400); });
});
