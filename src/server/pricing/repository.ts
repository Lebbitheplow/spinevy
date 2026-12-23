import type {
  Condition, ManualPrice, PriceHistoryPoint, PriceKind, PricePoint, PriceReport,
} from '../../shared/types.ts';
import { mostListed } from '../../shared/prices.ts';
import { transaction, type Db } from '../db/database.ts';
import type { Quote } from './ports.ts';
import { summarize } from './stats.ts';

type Row = Record<string, string | number | null>;
export type NewManualPrice = Omit<ManualPrice, 'id' | 'seenAt'>;

export class PriceRepository {
  readonly #db: Db;
  constructor(db: Db) { this.#db = db; }

  latest(isbn13: string, source: string): Omit<PriceReport, 'label'> | null {
    const snap = this.#db.prepare(
      'SELECT * FROM price_snapshots WHERE isbn13 = ? AND source = ? ORDER BY fetched_at DESC, id DESC LIMIT 1',
    ).get(isbn13, source) as Row | undefined;
    if (!snap) return null;
    const rows = this.#db.prepare('SELECT * FROM price_points WHERE snapshot_id = ?').all(snap.id as number) as Row[];
    const points = rows.map((r): PricePoint => ({
      condition: r.condition as Condition, kind: r.kind as PriceKind, low: Number(r.low), p25: Number(r.p25),
      median: Number(r.median), p75: Number(r.p75), high: Number(r.high), count: Number(r.count), url: r.url as string | null,
    }));
    return { source, fetchedAt: String(snap.fetched_at), total: Number(snap.total), excluded: Number(snap.excluded), points };
  }

  save(isbn13: string, source: string, quote: Quote, at: string): void {
    transaction(this.#db, () => {
      const { lastInsertRowid } = this.#db.prepare(
        'INSERT INTO price_snapshots (isbn13, source, fetched_at, total, excluded) VALUES (?,?,?,?,?)',
      ).run(isbn13, source, at, quote.total, quote.excluded);
      const insert = this.#db.prepare(`INSERT INTO price_points
        (snapshot_id, condition, kind, low, p25, median, p75, high, count, url) VALUES (?,?,?,?,?,?,?,?,?,?)`);
      for (const p of quote.points) {
        insert.run(lastInsertRowid, p.condition, p.kind, p.low, p.p25, p.median, p.p75, p.high, p.count, p.url);
      }
      this.#refreshCurrent(isbn13);
    });
  }

  addManual(userId: string, isbn13: string, price: NewManualPrice, at: string): void {
    transaction(this.#db, () => {
      this.#db.prepare('INSERT INTO manual_prices (isbn13, condition, kind, cents, place, seen_at, user_id) VALUES (?,?,?,?,?,?,?)')
        .run(isbn13, price.condition, price.kind, price.cents, price.place, at, userId);
      this.#refreshNoted(userId, isbn13);
    });
  }

  removeManual(userId: string, isbn13: string, id: number): boolean {
    return transaction(this.#db, () => {
      const { changes } = this.#db.prepare('DELETE FROM manual_prices WHERE id = ? AND isbn13 = ? AND user_id = ?').run(id, isbn13, userId);
      this.#refreshNoted(userId, isbn13);
      return changes > 0;
    });
  }

  manual(userId: string, isbn13: string): ManualPrice[] {
    const rows = this.#db.prepare(
      'SELECT id, condition, kind, cents, place, seen_at AS seenAt FROM manual_prices WHERE user_id = ? AND isbn13 = ? ORDER BY seen_at DESC, id DESC',
    ).all(userId, isbn13) as unknown as ManualPrice[];
    return rows.map((r) => ({ ...r }));
  }

  /**
   * One figure per day and condition: the last check of that day. Each condition follows a single source, the one with the
   * most listings, because a switch between two shops would look like a change in price.
   */
  history(isbn13: string): PriceHistoryPoint[] {
    const rows = this.#db.prepare(`SELECT day, condition, median, source, count FROM (
        SELECT date(s.fetched_at) AS day, p.condition, p.median, s.source, p.count,
          ROW_NUMBER() OVER (PARTITION BY date(s.fetched_at), p.condition, s.source ORDER BY s.fetched_at DESC, s.id DESC) AS n
        FROM price_snapshots s JOIN price_points p ON p.snapshot_id = s.id
        WHERE s.isbn13 = ? AND p.kind = 'ask') WHERE n = 1 ORDER BY day`).all(isbn13) as unknown as (PriceHistoryPoint & { source: string; count: number })[];
    const newest = [...new Map(rows.map((r) => [`${r.source} ${r.condition}`, r])).values()];
    return rows.filter((r) => mostListed(newest, r.condition)!.source === r.source)
      .map(({ day, condition, median }) => ({ day, condition, median }));
  }

  /** The lowest price anywhere, and the typical price where the most copies are listed. */
  #refreshCurrent(isbn13: string): void {
    const sources = this.#db.prepare('SELECT DISTINCT source FROM price_snapshots WHERE isbn13 = ?').all(isbn13) as { source: string }[];
    const asks = sources.flatMap((s) => this.latest(isbn13, s.source)!.points.filter((p) => p.kind === 'ask'));
    this.#db.prepare('DELETE FROM current_values WHERE isbn13 = ?').run(isbn13);
    const insert = this.#db.prepare('INSERT INTO current_values VALUES (?,?,?,?)');
    for (const condition of new Set(asks.map((p) => p.condition))) {
      const low = Math.min(...asks.filter((p) => p.condition === condition).map((p) => p.low));
      insert.run(isbn13, condition, low, mostListed(asks, condition)!.median);
    }
  }

  #refreshNoted(userId: string, isbn13: string): void {
    const points = summarize(this.manual(userId, isbn13).map((m) => ({ condition: m.condition, cents: m.cents, url: null })), 'ask');
    this.#db.prepare('DELETE FROM noted_values WHERE user_id = ? AND isbn13 = ?').run(userId, isbn13);
    const insert = this.#db.prepare('INSERT INTO noted_values VALUES (?,?,?,?,?)');
    for (const p of points) insert.run(userId, isbn13, p.condition, p.low, p.median);
  }
}
