import type { Db } from './database.ts';

/**
 * Keeps the answer to an expensive question until anything in the database changes. SQLite counts its own
 * changes, including those made by another process, so there is nothing to remember to invalidate.
 */
export class Memo {
  readonly #db: Db;
  readonly #kept = new Map<string, unknown>();
  #stamp = '';
  constructor(db: Db) { this.#db = db; }

  get<T>(key: string, work: () => T): T {
    const { own } = this.#db.prepare('SELECT total_changes() AS own').get() as { own: number };
    const { data_version: others } = this.#db.prepare('PRAGMA data_version').get() as { data_version: number };
    const stamp = `${own}:${others}`;
    if (stamp !== this.#stamp) { this.#kept.clear(); this.#stamp = stamp; }
    if (!this.#kept.has(key)) this.#kept.set(key, work());
    return this.#kept.get(key) as T;
  }
}
