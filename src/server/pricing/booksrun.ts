import { z } from 'zod';
import type { Book, Condition } from '../../shared/types.ts';
import { getJson, UpstreamError, type Fetcher } from '../http.ts';
import type { PriceSource, Quote } from './ports.ts';
import { summarize, type Offer } from './stats.ts';

const GRADES: Record<string, Condition> = { New: 'new', Good: 'good', Average: 'acceptable' };
const amount = z.union([z.number(), z.string()]);
const schema = z.object({
  result: z.object({ status: z.string(), text: z.union([z.string(), z.record(z.string(), amount)]).optional() }),
});

const keyRefused = () => new UpstreamError('BooksRun did not accept the API key. Check it in the settings file.');

/** What BooksRun will pay you in cash for the book today. */
export class BooksRunSource implements PriceSource {
  readonly id = 'booksrun';
  readonly label = 'BooksRun buyback';
  readonly #key: string;
  readonly #fetch: Fetcher;
  constructor(key: string, fetcher: Fetcher = fetch) { this.#key = key; this.#fetch = fetcher; }

  async quote(book: Book): Promise<Quote> {
    const url = `https://booksrun.com/api/price/sell/${book.isbn13}?key=${encodeURIComponent(this.#key)}`;
    const { body } = await getJson(this.#fetch, 'BooksRun', url);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new UpstreamError('BooksRun sent an unexpected answer.');
    const { status, text } = parsed.data.result;
    if (typeof text === 'string' || !text) {
      if (typeof text === 'string' && /key/i.test(text)) throw keyRefused();
      if (status !== 'success') throw new UpstreamError('BooksRun could not price this book.');
      return { points: [], total: 0, excluded: 0 };
    }
    // A zero offer means they are not buying it.
    const offers = Object.entries(text).flatMap(([grade, value]): Offer[] => {
      const condition = GRADES[grade];
      const cents = Math.round(Number(value) * 100);
      return condition && cents > 0 ? [{ condition, cents, url: `https://booksrun.com/sell-textbooks` }] : [];
    });
    return { points: summarize(offers, 'buyback'), total: offers.length, excluded: 0 };
  }
}

const SHOP_GRADES: Record<string, Condition> = {
  likenew: 'like_new', verygood: 'very_good', good: 'good', acceptable: 'acceptable',
};
// Where there is no copy the answer holds the word "none".
const copy = z.union([z.string(), z.object({
  price: amount, shipping_price: amount.nullish(), condition: z.string().nullish(), cart_url: z.string().nullish(),
})]);
const shopSchema = z.object({
  result: z.object({
    status: z.string(), message: z.string().nullish(),
    offers: z.union([z.array(z.unknown()).length(0), z.object({
      booksrun: z.union([z.string(), z.object({ used: copy, new: copy })]),
      marketplace: z.union([z.string(), z.array(z.object({ shipping: amount.nullish(), used: copy, new: copy }))]),
    })]),
  }),
});

/**
 * What copies sell for at BooksRun and the sellers on its site, item plus US shipping. Rentals and e-books are not counted.
 * Kept apart from the buyback offers so either can fail, or be a day old, without the other.
 */
export class BooksRunShop implements PriceSource {
  readonly id = 'booksrun-shop';
  readonly label = 'BooksRun';
  readonly #key: string;
  readonly #fetch: Fetcher;
  constructor(key: string, fetcher: Fetcher = fetch) { this.#key = key; this.#fetch = fetcher; }

  async quote(book: Book): Promise<Quote> {
    const url = `https://booksrun.com/api/v3/price/buy/${book.isbn13}?key=${encodeURIComponent(this.#key)}`;
    const { body } = await getJson(this.#fetch, 'BooksRun', url);
    const parsed = shopSchema.safeParse(body);
    if (!parsed.success) throw new UpstreamError('BooksRun sent an unexpected answer.');
    const { status, message, offers: found } = parsed.data.result;
    if (status !== 'success') throw /key/i.test(message ?? '') ? keyRefused() : new UpstreamError('BooksRun could not price this book.');
    if (Array.isArray(found)) return { points: [], total: 0, excluded: 0 };

    const own = typeof found.booksrun === 'string' ? [] : [{ ...found.booksrun, shipping: null }];
    const sellers = typeof found.marketplace === 'string' ? [] : found.marketplace;
    const copies = [...own, ...sellers].flatMap((seller) => (['new', 'used'] as const).flatMap((state) => {
      const item = seller[state];
      return typeof item === 'string' ? [] : [{ ...item, state, shipping: item.shipping_price ?? seller.shipping }];
    }));
    // BooksRun gives no condition for its own used copies, so there is nothing fair to compare them with.
    const offers = copies.flatMap((c): Offer[] => {
      const condition = c.state === 'new' ? 'new' : SHOP_GRADES[(c.condition ?? '').toLowerCase().replace(/[^a-z]/g, '')];
      const cents = Math.round((Number(c.price) + Number(c.shipping ?? NaN)) * 100);
      return condition && Number(c.price) > 0 && Number.isFinite(cents) ? [{ condition, cents, url: shopLink(c.cart_url) }] : [];
    });
    return { points: summarize(offers, 'ask'), total: copies.length, excluded: copies.length - offers.length };
  }
}

/** The link to buy a copy, without the affiliate ID BooksRun adds to it. */
function shopLink(link: string | null | undefined): string | null {
  const url = link ? URL.parse(link) : null;
  if (url?.origin !== 'https://booksrun.com') return null;
  url.searchParams.delete('afk');
  return url.href;
}
