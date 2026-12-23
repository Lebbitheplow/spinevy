import type { Status } from '../../shared/types.ts';
import type { Db } from '../db/database.ts';
import type { Pick, Shelved } from './ports.ts';

type Row = Record<string, string | number | null>;
export interface Saved { picks: Pick[]; stamp: string; builtAt: number }

export class RecommendRepository {
  readonly #db: Db;
  constructor(db: Db) { this.#db = db; }

  /** One entry per title, newest first, with the most telling status when there are several copies. */
  library(userId: string): Shelved[] {
    const rows = this.#db.prepare(`SELECT work_key, title, author_key, status FROM items
      WHERE user_id = ? AND work_key IS NOT NULL ORDER BY added_at DESC LIMIT 1000`).all(userId) as Row[];
    const seen = new Set<string>();
    return rows.flatMap((r) => {
      const workKey = String(r.work_key);
      if (seen.has(workKey) || !/^OL\d+W$/.test(workKey)) return [];
      seen.add(workKey);
      return [{ workKey, title: String(r.title), authorKey: r.author_key as string | null, status: r.status as Status }];
    });
  }

  /** Changes whenever the library does. */
  stamp(userId: string): string {
    const r = this.#db.prepare('SELECT COUNT(*) AS n, MAX(updated_at) AS at FROM items WHERE user_id = ?').get(userId) as Row;
    return `${r.n} ${r.at}`;
  }

  load(userId: string): Saved | null {
    const r = this.#db.prepare('SELECT picks, stamp, built_at FROM recommendations WHERE user_id = ?').get(userId) as Row | undefined;
    return r ? { picks: JSON.parse(String(r.picks)) as Pick[], stamp: String(r.stamp), builtAt: Number(r.built_at) } : null;
  }

  save(userId: string, { picks, stamp, builtAt }: Saved): void {
    this.#db.prepare('INSERT OR REPLACE INTO recommendations (user_id, picks, stamp, built_at) VALUES (?,?,?,?)').run(userId, JSON.stringify(picks), stamp, builtAt);
  }

  /** People who have used the app lately and own something to go by. */
  active(now: string): string[] {
    const rows = this.#db.prepare(`SELECT DISTINCT s.user_id FROM sessions s WHERE s.expires_at > ?
      AND EXISTS (SELECT 1 FROM items i WHERE i.user_id = s.user_id)`).all(now) as Row[];
    return rows.map((r) => String(r.user_id));
  }
}
