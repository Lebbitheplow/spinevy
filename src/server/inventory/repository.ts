import { randomUUID } from 'node:crypto';
import type { Condition, Item, LibraryStats, Status } from '../../shared/types.ts';
import { sortName, sortTitle } from '../catalog/names.ts';
import { transaction, type Db } from '../db/database.ts';
import { replay, type ItemChanges, type ItemEvent, type ItemState } from './events.ts';

type Row = Record<string, string | number | null>;
export type NewItem = Omit<ItemState, 'id' | 'addedAt'>;

export const SORTS = {
  author: 'i.author_sort, i.title_sort',
  title: 'i.title_sort',
  added: 'i.added_at DESC',
  value: 'value_cents IS NULL, value_cents DESC',
} as const;
export type Sort = keyof typeof SORTS;

export interface ItemQuery {
  status?: Status; author?: string; text?: string; sort: Sort; limit: number; offset: number;
}

// A copy with no condition recorded is valued as "good".
// Market prices come first; prices the person noted fill in conditions nobody is listing.
const VALUES = `LEFT JOIN current_values v ON v.isbn13 = i.isbn13 AND v.condition = COALESCE(i.condition, 'good')
  LEFT JOIN noted_values n ON n.user_id = i.user_id AND n.isbn13 = i.isbn13 AND n.condition = COALESCE(i.condition, 'good')`;
const SELECT = `SELECT i.*, COALESCE(v.median, n.median) AS value_cents, (SELECT pages FROM books b WHERE b.isbn13 = i.isbn13) AS pages,
    COALESCE((SELECT MIN(low) FROM current_values c WHERE c.isbn13 = i.isbn13),
      (SELECT MIN(low) FROM noted_values c WHERE c.user_id = i.user_id AND c.isbn13 = i.isbn13)) AS lowest_cents
  FROM items i ${VALUES}`;

/** One person's library. It is built for a user, so no call can reach into someone else's. */
export class InventoryRepository {
  readonly #db: Db;
  readonly #user: string;
  readonly #now: () => Date;
  constructor(db: Db, userId: string, now = () => new Date()) { this.#db = db; this.#user = userId; this.#now = now; }

  add(item: NewItem): Item {
    const id = randomUUID();
    this.#record(id, { type: 'ItemAdded', data: { ...item, id, addedAt: this.#now().toISOString() } });
    return this.get(id)!;
  }

  change(id: string, changes: ItemChanges): Item | null {
    if (!this.get(id)) return null;
    this.#record(id, { type: 'ItemChanged', data: changes });
    return this.get(id);
  }

  remove(id: string): boolean {
    if (!this.get(id)) return false;
    this.#record(id, { type: 'ItemRemoved', data: {} });
    return true;
  }

  restore(id: string): Item | null {
    if (!replay(this.events(id))?.removed) return null;
    this.#record(id, { type: 'ItemRestored', data: {} });
    return this.get(id);
  }

  get(id: string): Item | null {
    const row = this.#db.prepare(`${SELECT} WHERE i.user_id = ? AND i.id = ?`).get(this.#user, id) as Row | undefined;
    return row ? toItem(row) : null;
  }

  /** Everything recorded for this edition, or for the same title in another edition. */
  forBook(isbn13: string, workKey: string | null): Item[] {
    const rows = this.#db.prepare(`${SELECT} WHERE i.user_id = ? AND (i.isbn13 = ? OR i.work_key = ?) ORDER BY i.added_at`).all(this.#user, isbn13, workKey) as Row[];
    return rows.map(toItem);
  }

  list(query: ItemQuery): { items: Item[]; total: number } {
    const where = ['i.user_id = ?'];
    const args: (string | number)[] = [this.#user];
    if (query.status) { where.push('i.status = ?'); args.push(query.status); }
    if (query.author) { where.push('i.author_key = ?'); args.push(query.author); }
    for (const word of (query.text ?? '').split(/\s+/).filter(Boolean).slice(0, 8)) {
      const like = `%${word.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(`(i.title LIKE ? ESCAPE '\\' OR i.author_name LIKE ? ESCAPE '\\' OR i.location LIKE ? ESCAPE '\\' OR i.isbn13 LIKE ? ESCAPE '\\')`);
      args.push(like, like, like, like);
    }
    const filter = where.join(' AND ');
    const { total } = this.#db.prepare(`SELECT COUNT(*) AS total FROM items i WHERE ${filter}`).get(...args) as { total: number };
    const order = `${SORTS[query.sort]}, i.id`;
    // Picks the page first and prices only what is on it. Pricing every book just to show sixty is what made this slow.
    const picked = query.sort === 'value'
      ? `SELECT i.id, COALESCE(v.median, n.median) AS value_cents FROM items i ${VALUES}` : 'SELECT i.id FROM items i';
    const rows = this.#db.prepare(`${SELECT} WHERE i.id IN (SELECT id FROM (${picked} WHERE ${filter} ORDER BY ${order} LIMIT ? OFFSET ?)) ORDER BY ${order}`)
      .all(...args, query.limit, query.offset) as Row[];
    return { items: rows.map(toItem), total };
  }

  stats(): LibraryStats {
    const row = this.#db.prepare(`SELECT
        COUNT(CASE WHEN i.status = 'have' THEN 1 END) AS have,
        COUNT(CASE WHEN i.status = 'want' THEN 1 END) AS want,
        COUNT(CASE WHEN i.status = 'sold' THEN 1 END) AS sold,
        COALESCE(SUM(CASE WHEN i.status = 'have' THEN COALESCE(v.median, n.median) END), 0) AS valueCents,
        COUNT(CASE WHEN i.status = 'have' THEN COALESCE(v.median, n.median) END) AS pricedCount,
        COALESCE(SUM(CASE WHEN i.status = 'have' THEN i.paid_cents END), 0) AS paidCents,
        COALESCE(SUM(CASE WHEN i.status = 'sold' THEN i.sold_cents END), 0) AS soldCents
      FROM items i ${VALUES} WHERE i.user_id = ?`).get(this.#user);
    return { ...(row as unknown as LibraryStats) };
  }

  /** Everywhere this person keeps books, the busiest place first. */
  places(): string[] {
    const rows = this.#db.prepare(`SELECT location FROM items WHERE user_id = ? AND location <> ''
      GROUP BY location ORDER BY COUNT(*) DESC, location LIMIT 50`).all(this.#user) as Row[];
    return rows.map((r) => String(r.location));
  }

  events(id: string): ItemEvent[] {
    const rows = this.#db.prepare('SELECT type, data FROM item_events WHERE item_id = ? AND user_id = ? ORDER BY seq').all(id, this.#user) as Row[];
    return rows.map((r) => ({ type: r.type, data: JSON.parse(String(r.data)) }) as ItemEvent);
  }

  /** Throws the projection away and rebuilds it from the log. */
  rebuild(): void {
    transaction(this.#db, () => {
      this.#db.prepare('DELETE FROM items WHERE user_id = ?').run(this.#user);
      const rows = this.#db.prepare('SELECT item_id, MAX(at) AS at FROM item_events WHERE user_id = ? GROUP BY item_id').all(this.#user) as Row[];
      for (const row of rows) this.#project(String(row.item_id), String(row.at));
    });
  }

  #record(id: string, event: ItemEvent): void {
    const at = this.#now().toISOString();
    transaction(this.#db, () => {
      this.#db.prepare('INSERT INTO item_events (item_id, type, data, at, user_id) VALUES (?,?,?,?,?)')
        .run(id, event.type, JSON.stringify(event.data), at, this.#user);
      this.#project(id, at);
    });
  }

  #project(id: string, at: string): void {
    const result = replay(this.events(id));
    if (!result || result.removed) { this.#db.prepare('DELETE FROM items WHERE id = ? AND user_id = ?').run(id, this.#user); return; }
    const s = result.state;
    this.#db.prepare(`INSERT OR REPLACE INTO items (id, isbn13, work_key, title, title_sort, author_key, author_name,
        author_sort, cover_url, status, condition, paid_cents, sold_cents, target_cents, location, notes, added_at, updated_at, user_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, s.isbn13, s.workKey, s.title, sortTitle(s.title), s.authorKey, s.authorName, sortName(s.authorName),
        s.coverUrl, s.status, s.condition, s.paidCents, s.soldCents, s.targetCents, s.location, s.notes, s.addedAt, at, this.#user);
  }
}

function toItem(r: Row): Item {
  return {
    id: String(r.id), isbn13: r.isbn13 as string | null, workKey: r.work_key as string | null, title: String(r.title),
    authorKey: r.author_key as string | null, authorName: String(r.author_name), coverUrl: r.cover_url as string | null,
    status: r.status as Status, condition: r.condition as Condition | null,
    paidCents: r.paid_cents as number | null, soldCents: r.sold_cents as number | null, targetCents: r.target_cents as number | null,
    location: String(r.location), notes: String(r.notes), addedAt: String(r.added_at), updatedAt: String(r.updated_at),
    valueCents: r.value_cents as number | null, lowestCents: r.lowest_cents as number | null, pages: r.pages as number | null,
  };
}
