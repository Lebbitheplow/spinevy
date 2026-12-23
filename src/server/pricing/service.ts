import type { Book, BookPrices } from '../../shared/types.ts';
import { Rest } from '../cache/pace.ts';
import { UpstreamError } from '../http.ts';
import type { PriceSource } from './ports.ts';
import type { NewManualPrice, PriceRepository } from './repository.ts';

const FRESH_FOR = 24 * 3_600_000;
/** Asking again sooner than this changes nothing, and each ask spends some of a daily allowance. */
const RECHECK_AFTER = 60_000;

export class PricingService {
  readonly #repo: PriceRepository;
  readonly #sources: PriceSource[];
  readonly #now: () => Date;
  /** A source that said its limit is reached is left alone for a quarter of an hour instead of being asked for every book. */
  readonly #rest: Rest;
  readonly #inFlight = new Map<string, Promise<void>>();
  constructor(repo: PriceRepository, sources: PriceSource[], now = () => new Date()) {
    this.#repo = repo; this.#sources = sources; this.#now = now;
    this.#rest = new Rest(15 * 60_000, () => now().getTime());
  }

  /** Reuses anything under a day old. One source failing never hides the others. */
  async pricesFor(userId: string, book: Book, refresh = false): Promise<BookPrices> {
    const errors: BookPrices['errors'] = [];
    await Promise.all(this.#sources.map(async (source) => {
      try {
        await this.#update(source, book, refresh);
      } catch (error) {
        if (!(error instanceof UpstreamError)) console.error(`[${source.id}]`, error);
        const message = error instanceof UpstreamError ? error.message : 'Something went wrong reading prices.';
        errors.push({ source: source.id, label: source.label, message });
      }
    }));
    return {
      reports: this.#sources.flatMap((s) => {
        const report = this.#repo.latest(book.isbn13, s.id);
        return report ? [{ ...report, label: s.label }] : [];
      }),
      manual: this.#repo.manual(userId, book.isbn13), history: this.#repo.history(book.isbn13), errors,
    };
  }

  #update(source: PriceSource, book: Book, refresh: boolean): Promise<void> {
    const last = this.#repo.latest(book.isbn13, source.id);
    if (last && this.#now().getTime() - Date.parse(last.fetchedAt) < (refresh ? RECHECK_AFTER : FRESH_FOR)) return Promise.resolve();
    // Two tabs asking for the same book should cost one API call.
    const key = `${source.id}:${book.isbn13}`;
    const running = this.#inFlight.get(key);
    if (running) return running;
    if (this.#rest.resting(source.id)) return Promise.reject(new UpstreamError(`${source.label} reached its limit. It is asked again in a few minutes.`, 429));
    const job = source.quote(book)
      .then((quote) => this.#repo.save(book.isbn13, source.id, quote, this.#now().toISOString()))
      .catch((error) => { this.#rest.note(source.id, error); throw error; })
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, job);
    return job;
  }

  note(userId: string, isbn13: string, price: NewManualPrice): void { this.#repo.addManual(userId, isbn13, price, this.#now().toISOString()); }
  removeNote(userId: string, isbn13: string, id: number): boolean { return this.#repo.removeManual(userId, isbn13, id); }
}
