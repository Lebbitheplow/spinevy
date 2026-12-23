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
      if (typeof text === 'string' && /key/i.test(text)) throw new UpstreamError('BooksRun did not accept the API key. Check config/.env.');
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
