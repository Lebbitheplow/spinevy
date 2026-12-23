import type { Db } from '../db/database.ts';

const DAY = 86_400_000;
export interface Shelf { freshMs: number; keepMs: number }
/** Titles and subjects hardly change; what matters is not asking twice. */
export const CATALOG: Shelf = { freshMs: 7 * DAY, keepMs: 90 * DAY };
/** Nothing found may only mean not found yet. */
const EMPTY_FOR = DAY;
const MAX_ROWS = 6000;
const PRUNE_EVERY = 200;

type Row = { data: string; fetched_at: number };
const isEmpty = (value: unknown) => value === null || (Array.isArray(value) && !value.length);

/**
 * Remembers what other services answered, across restarts and for everyone. A recent answer is used as it is.
 * An older one is still handed over at once while a new one is fetched behind the scenes, so nobody waits for,
 * or is let down by, a service that is slow or offline.
 */
export class ApiCache {
  readonly #db: Db;
  readonly #now: () => number;
  readonly #inFlight = new Map<string, Promise<unknown>>();
  #saves = 0;
  constructor(db: Db, now: () => number = Date.now) { this.#db = db; this.#now = now; }

  async get<T>(key: string, ask: () => Promise<T>, { freshMs, keepMs }: Shelf = CATALOG): Promise<T> {
    const kept = this.peek<T>(key, keepMs);
    if (!kept) return this.#ask(key, ask);
    if (kept.age > (isEmpty(kept.value) ? Math.min(EMPTY_FOR, freshMs) : freshMs)) {
      const fresh = this.#ask(key, ask);
      // Old nothing is no use to anyone, so that is the one case worth waiting for.
      if (isEmpty(kept.value)) return fresh.catch(() => kept.value);
      fresh.catch(() => {});
    }
    return kept.value;
  }

  peek<T>(key: string, keepMs = CATALOG.keepMs): { value: T; age: number } | null {
    const row = this.#db.prepare('SELECT data, fetched_at FROM api_cache WHERE key = ?').get(key) as Row | undefined;
    if (!row) return null;
    const age = this.#now() - row.fetched_at;
    return age > keepMs ? null : { value: JSON.parse(row.data) as T, age };
  }

  put(key: string, value: unknown): void {
    this.#db.prepare('INSERT OR REPLACE INTO api_cache (key, data, fetched_at) VALUES (?,?,?)').run(key, JSON.stringify(value), this.#now());
    if (++this.#saves % PRUNE_EVERY === 0) {
      this.#db.prepare('DELETE FROM api_cache WHERE key NOT IN (SELECT key FROM api_cache ORDER BY fetched_at DESC LIMIT ?)').run(MAX_ROWS);
    }
  }

  /** Two people asking the same thing at once cost one request. A failure is never remembered. */
  #ask<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const running = this.#inFlight.get(key);
    if (running) return running as Promise<T>;
    const job = ask().then((value) => { this.put(key, value); return value; }).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, job);
    return job;
  }
}
