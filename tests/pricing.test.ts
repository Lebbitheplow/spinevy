import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogRepository } from '../src/server/catalog/repository.ts';
import { openDatabase } from '../src/server/db/database.ts';
import { UpstreamError } from '../src/server/http.ts';
import { BooksRunShop, BooksRunSource } from '../src/server/pricing/booksrun.ts';
import { EbaySource } from '../src/server/pricing/ebay.ts';
import type { PriceSource } from '../src/server/pricing/ports.ts';
import { PriceRepository } from '../src/server/pricing/repository.ts';
import { PricingService } from '../src/server/pricing/service.ts';
import { summarize } from '../src/server/pricing/stats.ts';
import { BOOK, json, listing } from './fixtures.ts';

const TOKEN = { access_token: 't', expires_in: 7200 };
const ebayFetch = (...pages: unknown[]) => {
  const calls: string[] = [];
  const fetcher = vi.fn(async (url: string | URL | Request) => {
    if (String(url).includes('oauth2')) return json(TOKEN);
    calls.push(String(url));
    return json(pages[Math.min(calls.length - 1, pages.length - 1)]);
  });
  return { fetcher: fetcher as unknown as typeof fetch, calls };
};

describe('summarize', () => {
  it('gives low, typical and high per condition', () => {
    const points = summarize([400, 800, 600, 2000].map((cents) => ({ condition: 'good' as const, cents, url: `u${cents}` })), 'ask');
    expect(points).toEqual([{ condition: 'good', kind: 'ask', low: 400, p25: 550, median: 700, p75: 1100, high: 2000, count: 4, url: 'u400' }]);
  });
});

describe('EbaySource', () => {
  const source = (f: typeof fetch) => new EbaySource({ clientId: 'a', clientSecret: 'b', zip: '10001' }, f);

  it('adds shipping and splits by condition', async () => {
    const { fetcher, calls } = ebayFetch({ total: 3, itemSummaries: [
      listing('5000', '4.00', '3.99'), listing('5000', '9.00', '0.00'), listing('1000', '15.50', '0.00'),
    ] });
    const quote = await source(fetcher).quote(BOOK);
    expect(quote.points.map((p) => [p.condition, p.low, p.high, p.count])).toEqual([['new', 1550, 1550, 1], ['good', 799, 900, 2]]);
    expect(calls[0]).toContain(`gtin=${BOOK.isbn13}`);
  });

  it('leaves out lots, signed copies, unknown shipping, other currencies and ungraded listings', async () => {
    const { fetcher } = ebayFetch({ total: 6, itemSummaries: [
      listing('5000', '5.00', '0.00'), listing('5000', '40.00', '0.00', 'Lot of 9 Stephen King'),
      listing('5000', '400.00', '0.00', 'The Shining SIGNED'), listing('5000', '5.00', null),
      { ...listing('5000', '1.00', '0.00'), price: { value: '1.00', currency: 'GBP' } }, listing('3000', '2.00', '0.00'),
    ] });
    const quote = await source(fetcher).quote(BOOK);
    expect(quote.points).toHaveLength(1);
    expect(quote.points[0]).toMatchObject({ low: 500, high: 500, count: 1 });
    expect(quote.excluded).toBe(5);
  });

  it('falls back to a keyword search when the product code finds nothing', async () => {
    const { fetcher, calls } = ebayFetch({ total: 0 }, { total: 1, itemSummaries: [listing('4000', '6.00', '0.00')] });
    expect((await source(fetcher).quote(BOOK)).points).toHaveLength(1);
    expect(calls[1]).toContain(`q=${BOOK.isbn13}`);
  });

  it('reads further pages, up to three', async () => {
    const { fetcher, calls } = ebayFetch({ total: 5000, itemSummaries: [listing('5000', '5.00', '0.00')] });
    expect((await source(fetcher).quote(BOOK)).points[0]!.count).toBe(3);
    expect(calls).toHaveLength(3);
  });

  it('renews an expired token once', async () => {
    let searches = 0;
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('oauth2')) return json(TOKEN);
      return ++searches === 1 ? json({}, 401) : json({ total: 1, itemSummaries: [listing('5000', '5.00', '0.00')] });
    }) as unknown as typeof fetch;
    expect((await source(fetcher).quote(BOOK)).points).toHaveLength(1);
  });

  it('says so when the keys are wrong', async () => {
    const fetcher = (async () => json({ error: 'invalid_client' }, 401)) as unknown as typeof fetch;
    await expect(source(fetcher).quote(BOOK)).rejects.toThrow(/did not accept the API keys/);
  });
});

describe('BooksRunSource', () => {
  const source = (body: unknown) => new BooksRunSource('k', (async () => json(body)) as unknown as typeof fetch);
  it('maps grades and drops zero offers', async () => {
    const quote = await source({ result: { status: 'success', text: { Average: 0, Good: 2.5, New: '4.10' } } }).quote(BOOK);
    expect(quote.points.map((p) => [p.condition, p.kind, p.low])).toEqual([['new', 'buyback', 410], ['good', 'buyback', 250]]);
  });
  it('reports a bad key', async () => {
    await expect(source({ result: { status: 'error', text: 'Wrong API access key' } }).quote(BOOK)).rejects.toThrow(/API key/);
  });
});

describe('BooksRunShop', () => {
  const source = (result: unknown) => new BooksRunShop('k', (async () => json({ result })) as unknown as typeof fetch);
  const cart = (id: string) => `https://booksrun.com/user/buy/cart/add/${id}?afk=12345`;
  const used = (price: number, condition: string) => ({ price, condition, cart_url: cart(condition) });
  const found = (booksrun: unknown, marketplace: unknown) => source({ status: 'success', message: '', offers: { booksrun, marketplace, international_shipping: [] } }).quote(BOOK);

  it('adds shipping, grades each seller and leaves the affiliate ID out of links', async () => {
    const quote = await found(
      { used: 'none', new: { price: 47.38, shipping_price: 0, cart_url: cart('n') }, rent: { 35: { price: 1, shipping_price: 0 } }, ebook: { perpetual: { price: 2 } } },
      [{ seller: 'A', shipping: 3.99, used: used(7.89, 'Good'), new: 'none' }, { seller: 'B', shipping: 0, used: used(9.5, 'VeryGood'), new: { price: 40, cart_url: cart('m') } }],
    );
    expect(quote.points.map((p) => [p.condition, p.kind, p.low, p.high, p.count])).toEqual([
      ['new', 'ask', 4000, 4738, 2], ['very_good', 'ask', 950, 950, 1], ['good', 'ask', 1188, 1188, 1]]);
    expect(quote.points[2]!.url).toBe('https://booksrun.com/user/buy/cart/add/Good');
    expect(quote).toMatchObject({ total: 4, excluded: 0 });
  });
  it('leaves out copies with no condition or shipping cost, and links to anywhere else', async () => {
    const quote = await found({ used: { price: 8.52, shipping_price: 1.99, cart_url: cart('u') }, new: 'none' },
      [{ seller: 'A', shipping: null, used: used(1, 'Good'), new: 'none' }, { seller: 'B', shipping: 1, used: { ...used(2, 'Acceptable'), cart_url: 'https://elsewhere.example/' }, new: 'none' }]);
    expect(quote.points).toMatchObject([{ condition: 'acceptable', low: 300, url: null }]);
    expect(quote).toMatchObject({ total: 3, excluded: 2 });
  });
  it('copes with nothing for sale', async () => {
    expect(await found({ used: 'none', new: 'none' }, 'none')).toEqual({ points: [], total: 0, excluded: 0 });
    expect(await source({ status: 'success', message: '', offers: [] }).quote(BOOK)).toEqual({ points: [], total: 0, excluded: 0 });
  });
  it('reports a bad key', async () => {
    await expect(source({ status: 'error', message: 'Wrong API access key', offers: [] }).quote(BOOK)).rejects.toThrow(/API key/);
  });
});

describe('PricingService', () => {
  let repo: PriceRepository;
  let handle: ReturnType<typeof openDatabase>;
  let clock: Date;
  const points = summarize([{ condition: 'good', cents: 700, url: null }], 'ask');
  const fake = (quote: PriceSource['quote'], id = 'a'): PriceSource => ({ id, label: id, quote });

  beforeEach(() => {
    handle = openDatabase(':memory:');
    new CatalogRepository(handle).saveBook(BOOK, 'test', '2026-01-01T00:00:00Z');
    repo = new PriceRepository(handle);
    clock = new Date('2026-01-01T00:00:00Z');
  });

  it('reuses prices for a day, then checks again', async () => {
    const quote = vi.fn(async () => ({ points, total: 1, excluded: 0 }));
    const service = new PricingService(repo, [fake(quote)], () => clock);
    await service.pricesFor('u1', BOOK);
    await service.pricesFor('u1', BOOK);
    expect(quote).toHaveBeenCalledTimes(1);
    clock = new Date('2026-01-02T01:00:00Z');
    expect((await service.pricesFor('u1', BOOK)).history).toHaveLength(2);
    await service.pricesFor('u1', BOOK, true);
    expect(quote).toHaveBeenCalledTimes(2);
    clock = new Date('2026-01-02T01:02:00Z');
    await service.pricesFor('u1', BOOK, true);
    expect(quote).toHaveBeenCalledTimes(3);
  });

  it('takes the typical price and its history from the shop with the most listings, and the lowest from any', async () => {
    const at = (...cents: number[]) => async () => ({ points: summarize(cents.map((c) => ({ condition: 'good' as const, cents: c, url: null })), 'ask'), total: cents.length, excluded: 0 });
    const small = fake(at(300), 'a');
    await new PricingService(repo, [small], () => clock).pricesFor('u1', BOOK);
    clock = new Date('2026-01-03T00:00:00Z');
    const { history } = await new PricingService(repo, [small, fake(at(800, 900, 1000), 'b')], () => clock).pricesFor('u1', BOOK);
    expect(history).toEqual([{ day: '2026-01-03', condition: 'good', median: 900 }]);
    expect({ ...handle.prepare('SELECT low, median FROM current_values').get() }).toEqual({ low: 300, median: 900 });
  });

  it('shares one request between simultaneous lookups', async () => {
    const quote = vi.fn(async () => ({ points, total: 1, excluded: 0 }));
    const service = new PricingService(repo, [fake(quote)], () => clock);
    await Promise.all([service.pricesFor('u1', BOOK), service.pricesFor('u1', BOOK)]);
    expect(quote).toHaveBeenCalledTimes(1);
  });

  it('keeps working sources when one fails, and shows the last good prices', async () => {
    let fail = false;
    const flaky = fake(async () => { if (fail) throw new UpstreamError('down'); return { points, total: 1, excluded: 0 }; }, 'flaky');
    const service = new PricingService(repo, [flaky, fake(async () => ({ points, total: 1, excluded: 0 }), 'ok')], () => clock);
    await service.pricesFor('u1', BOOK);
    fail = true;
    clock = new Date('2026-01-01T00:05:00Z');
    const result = await service.pricesFor('u1', BOOK, true);
    expect(result.reports.map((r) => r.source)).toEqual(['flaky', 'ok']);
    expect(result.errors).toEqual([{ source: 'flaky', label: 'flaky', message: 'down' }]);
  });
});
