import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryRepository } from '../src/server/inventory/repository.ts';
import { compose } from '../src/server/compose.ts';
import type { AuthorDetail, Item, Lookup, SearchResults, WorkEditions } from '../src/shared/types.ts';
import { json, listing } from './fixtures.ts';

const ISBN = '9780307743657';
const works = { docs: [
  { key: '/works/OL81633W', title: 'The Shining', first_publish_year: 1977, edition_count: 98 },
  { key: '/works/OL81626W', title: 'Carrie', first_publish_year: 1974, edition_count: 121 },
] };

const editions = { size: 7, entries: [
  { title: 'El resplandor', isbn_13: ['9789500732062'], publish_date: '2010', languages: [{ key: '/languages/spa' }] },
  { title: 'The Shining', isbn_10: ['0307743659'], publishers: ['Anchor Books'], publish_date: 'June 26, 2012', physical_format: 'Paperback', covers: [-1, 14654468] },
  { title: 'The Shining', isbn_13: ['978-0-385-12167-5'], publishers: ['Doubleday'], publish_date: '1977', languages: [{ key: '/languages/eng' }] },
  { title: 'The Shining', isbn_13: ['9780307743657'], publish_date: '2013' },
  { title: 'Shining', isbn_13: ['9783404130894'], publish_date: '2019' },
  { title: 'The Shining', publish_date: '1977' },
  { title: 'The Shining', isbn_13: 'not a list' },
] };

function upstream(url: string): Response {
  if (url.includes('oauth2')) return json({ access_token: 't', expires_in: 7200 });
  if (url.includes('bibkeys=LCCN%3A76024202')) return json({ 'LCCN:76024202': { identifiers: { isbn_10: ['0307743659'], lccn: ['76024202'] } } });
  if (url.includes('/works/OL81633W/editions.json')) return json(editions);
  if (url.includes('/works/OL81633W.json')) return json({ title: 'The Shining' });
  if (url.includes('item_summary')) return json({ total: 2, itemSummaries: [listing('5000', '5.00', '1.00'), listing('4000', '8.00', '1.00')] });
  if (url.includes('/api/books?')) {
    return url.includes(ISBN) ? json({ [`ISBN:${ISBN}`]: {
      title: 'The Shining', authors: [{ name: 'Stephen King', url: 'http://openlibrary.org/authors/OL19981A/Stephen_King' }],
      publishers: [{ name: 'Anchor Books' }], publish_date: '2012', number_of_pages: 688,
    } }) : json({});
  }
  if (url.includes('/isbn/')) return json({ works: [{ key: '/works/OL81633W' }], covers: [14654468], physical_format: 'Paperback' });
  if (url.includes('/search.json')) return json(works);
  if (url.includes('/authors/OL19981A.json')) return json({ name: 'Stephen King' });
  return json({}, 404);
}

let system: ReturnType<typeof compose>;
let fetcher: ReturnType<typeof vi.fn>;
let cookie = '';
let library: InventoryRepository;

async function call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await system.app.request(path, {
    method, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: (res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T };
}

beforeEach(async () => {
  fetcher = vi.fn(async (url: string | URL | Request) => upstream(String(url)));
  system = compose({
    host: '', port: 1, dbPath: ':memory:', coverDir: join(tmpdir(), 'spinevy-test-covers'), demo: false, ebay: { clientId: 'a', clientSecret: 'b', zip: '' },
    booksrunKey: null, googleBooksKey: null, publicUrl: null, trustedProxy: null,
  }, () => '10.0.0.1', fetcher as unknown as typeof fetch);
  const { user, token } = await system.accounts.accept(system.accounts.setupLink()!, 'tester', 'correct horse');
  cookie = `spinevy=${token}`;
  library = new InventoryRepository(system.db, user.id);
});

describe('scanning', () => {
  it('finds a book once, then answers from the database', async () => {
    const first = await call<Lookup>('GET', '/api/books/0307743659');
    expect(first.body.book).toMatchObject({ isbn13: ISBN, title: 'The Shining', workKey: 'OL81633W', format: 'Paperback' });
    const calls = fetcher.mock.calls.length;
    await call('GET', `/api/books/${ISBN}`);
    expect(fetcher.mock.calls.length).toBe(calls);
  });
  it('explains store barcodes and unknown books', async () => {
    expect((await call('GET', '/api/books/071831004957')).status).toBe(400);
    expect((await call('GET', '/api/books/9780804429573')).status).toBe(404);
  });
  it('lets you type in a book no catalog has', async () => {
    expect((await call('POST', '/api/books/9780804429573', { title: 'Old book', author: 'Jane Roe' })).status).toBe(201);
    expect((await call<Lookup>('GET', '/api/books/9780804429573')).body.book.authors[0]!.key).toBe('local-jane-roe');
  });
  it('never lets a typed-in title stand in for a book the catalogs know', async () => {
    expect((await call<{ error: string }>('POST', `/api/books/${ISBN}`, { title: 'Something else' })).body.error).toMatch(/already in the catalog/);
    expect((await call<Lookup>('GET', `/api/books/${ISBN}`)).body.book.title).toBe('The Shining');
  });
});

describe('searching', () => {
  const search = (q: string) => call<SearchResults>('GET', `/api/search?q=${encodeURIComponent(q)}`);

  it('finds titles by name, with what you already have of them', async () => {
    await call('POST', '/api/items', { isbn13: ISBN, status: 'have' });
    const { body } = await search('shining');
    expect(body.isbn13).toBeNull();
    expect(body.works.map((w) => [w.title, w.editions, w.state])).toEqual([['The Shining', 98, 'have'], ['Carrie', 121, null]]);
  });
  it('goes straight to the book a library number names', async () => {
    expect((await search('lccn 76-24202')).body).toEqual({ isbn13: ISBN, authors: [], works: [] });
  });
  it('falls back to the title when that edition has no ISBN', async () => {
    const { body } = await search('ocm02798491');
    expect(body.isbn13).toBeNull();
    expect(body.works).toHaveLength(2);
    expect(fetcher.mock.calls.map((c) => String(c[0])).some((url) => url.includes('q=oclc%3A2798491'))).toBe(true);
  });
  it('lists the editions of a title that can be priced, likeliest first', async () => {
    const { body } = await call<WorkEditions>('GET', '/api/works/OL81633W/editions');
    expect(body).toMatchObject({ key: 'OL81633W', title: 'The Shining', total: 7 });
    expect(body.editions.map((e) => [e.isbn13, e.published, e.language])).toEqual([
      [ISBN, 'June 26, 2012', null], ['9780385121675', '1977', 'eng'], ['9783404130894', '2019', null], ['9789500732062', '2010', 'spa'],
    ]);
    expect(body.editions[0]).toMatchObject({ publisher: 'Anchor Books', format: 'Paperback', coverUrl: 'https://covers.openlibrary.org/b/id/14654468-M.jpg' });
    expect((await call('GET', '/api/works/OL1W/editions')).status).toBe(404);
    expect((await call('GET', '/api/works/OL1A/editions')).status).toBe(400);
  });
});

describe('inventory', () => {
  const add = (body: object) => call<Item>('POST', '/api/items', body);

  it('values a copy by its own condition', async () => {
    await call('GET', `/api/books/${ISBN}/prices`);
    const item = (await add({ isbn13: ISBN, status: 'have', condition: 'very_good', paidCents: 200 })).body;
    expect(item).toMatchObject({ valueCents: 900, lowestCents: 600, title: 'The Shining', authorName: 'Stephen King' });
    expect((await call('GET', '/api/items/stats')).body).toMatchObject({ have: 1, valueCents: 900, paidCents: 200 });
  });

  it('turns a wanted title into an owned copy when you buy any edition of it', async () => {
    const want = (await add({ workKey: 'OL81633W', title: 'The Shining', authorKey: 'OL19981A', authorName: 'Stephen King', status: 'want', targetCents: 500 })).body;
    const have = (await add({ isbn13: ISBN, status: 'have', condition: 'good' })).body;
    expect(have.id).toBe(want.id);
    expect(have).toMatchObject({ status: 'have', isbn13: ISBN, targetCents: 500 });
    await add({ isbn13: ISBN, status: 'have', condition: 'new' });
    expect((await call('GET', '/api/items/stats')).body).toMatchObject({ have: 2, want: 0 });
  });

  it('shows what you have, want and are missing for an author', async () => {
    await add({ isbn13: ISBN, status: 'have' });
    const author = (await call<AuthorDetail>('GET', '/api/authors/OL19981A')).body;
    expect(author.works.map((w) => [w.title, w.state, w.copies])).toEqual([['Carrie', null, 0], ['The Shining', 'have', 1]]);
    expect((await call('GET', '/api/authors')).body).toEqual([{ key: 'OL19981A', name: 'Stephen King', have: 1, want: 0, followed: false }]);
  });

  it('filters, searches and sorts', async () => {
    await add({ isbn13: ISBN, status: 'have', location: 'Box 4' });
    await add({ workKey: 'OL81626W', title: 'Carrie', authorKey: 'OL19981A', authorName: 'Stephen King', status: 'want' });
    const titles = async (q: string) => (await call<{ items: Item[] }>('GET', `/api/items?${q}`)).body.items.map((i) => i.title);
    expect(await titles('sort=title')).toEqual(['Carrie', 'The Shining']);
    expect(await titles('status=want')).toEqual(['Carrie']);
    expect(await titles('q=king+box')).toEqual(['The Shining']);
    expect(await titles('q=%25')).toEqual([]);
    expect((await call('GET', '/api/items?sort=evil')).status).toBe(400);
  });

  it('undoes a removal, and rebuilds identically from the event log', async () => {
    const item = (await add({ isbn13: ISBN, status: 'have', notes: 'first' })).body;
    await call('PATCH', `/api/items/${item.id}`, { notes: 'second', status: 'sold', soldCents: 900 });
    await call('DELETE', `/api/items/${item.id}`);
    expect((await call('GET', '/api/items/stats')).body).toMatchObject({ sold: 0 });
    const restored = (await call<Item>('POST', `/api/items/${item.id}/restore`)).body;
    expect(restored).toMatchObject({ notes: 'second', status: 'sold', soldCents: 900 });
    library.rebuild();
    expect(library.get(item.id)).toEqual(restored);
  });

  it('exports CSV that spreadsheets will not run', async () => {
    await add({ isbn13: ISBN, status: 'have', notes: '=HYPERLINK("x"), y' });
    const csv = (await call<string>('GET', '/api/items/export')).body;
    expect(csv).toContain(`"'=HYPERLINK(""x""), y"`);
  });
});

describe('safety', () => {
  it('refuses changes from other sites and bad input', async () => {
    const item = { isbn13: ISBN, status: 'have' };
    expect((await call('POST', '/api/items', item, { Origin: 'https://evil.example', Host: 'localhost' })).status).toBe(403);
    expect((await call('POST', '/api/items', item, { Origin: 'http://localhost', Host: 'localhost' })).status).toBe(201);
    // What a plain web form on another site is able to send.
    expect((await call('POST', '/api/items', item, { 'Content-Type': 'text/plain' })).status).toBe(400);
    expect((await call('POST', '/api/items', { ...item, paidCents: -1 })).status).toBe(400);
    expect((await call('POST', '/api/items', { ...item, admin: true })).status).toBe(400);
    expect((await call('GET', '/api/authors/..%2F..%2Fx')).status).toBe(400);
  });
  it('uses your own price notes when nothing is listed, and removes them cleanly', async () => {
    fetcher.mockImplementation(async (url: string | URL | Request) =>
      String(url).includes('item_summary') ? json({ total: 0 }) : upstream(String(url)));
    await call('POST', `/api/books/${ISBN}/prices`, { condition: 'good', kind: 'sold', cents: 750, place: 'Book fair' });
    const item = (await call<Item>('POST', '/api/items', { isbn13: ISBN, status: 'have' })).body;
    expect(item.valueCents).toBe(750);
    const prices = (await call<{ manual: { id: number }[] }>('GET', `/api/books/${ISBN}/prices`)).body;
    await call('DELETE', `/api/books/${ISBN}/prices/${prices.manual[0]!.id}`);
    expect(library.get(item.id)!.valueCents).toBeNull();
  });
});
