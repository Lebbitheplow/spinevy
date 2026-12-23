import type { AuthorDetail, AuthorRef, AuthorSummary, AuthorWork, Book, Status } from '../../shared/types.ts';
import { transaction, type Db } from '../db/database.ts';
import { sortName } from './names.ts';
import type { WorkRecord } from './ports.ts';

type Row = Record<string, string | number | null>;
export interface WorkState { state: Status; itemId: string; copies: number }

export class CatalogRepository {
  readonly #db: Db;
  constructor(db: Db) { this.#db = db; }

  findBook(isbn13: string): Book | null {
    const row = this.#db.prepare('SELECT * FROM books WHERE isbn13 = ?').get(isbn13) as Row | undefined;
    if (!row) return null;
    const authors = this.#db.prepare(
      'SELECT a.key, a.name FROM book_authors b JOIN authors a ON a.key = b.author_key WHERE b.isbn13 = ? ORDER BY b.position',
    ).all(isbn13) as unknown as AuthorRef[];
    return {
      isbn13, title: String(row.title), subtitle: row.subtitle as string | null, authors: authors.map((a) => ({ ...a })),
      publisher: row.publisher as string | null, published: row.published as string | null,
      pages: row.pages as number | null, format: row.format as string | null,
      coverUrl: row.cover_url as string | null, workKey: row.work_key as string | null,
    };
  }

  /** A book saved while Open Library answered only half the question: it has no title record, and it has been a while. */
  isIncomplete(isbn13: string, before: string): boolean {
    return !!this.#db.prepare(`SELECT 1 FROM books WHERE isbn13 = ? AND work_key IS NULL AND source = 'openlibrary' AND fetched_at < ?`).get(isbn13, before);
  }

  saveBook(book: Book, source: string, at: string): void {
    transaction(this.#db, () => {
      this.#db.prepare(`INSERT INTO books (isbn13,title,subtitle,publisher,published,pages,format,cover_url,work_key,source,fetched_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT (isbn13) DO UPDATE SET title=excluded.title, subtitle=excluded.subtitle, publisher=excluded.publisher,
          published=excluded.published, pages=excluded.pages, format=excluded.format, cover_url=excluded.cover_url,
          work_key=excluded.work_key, source=excluded.source, fetched_at=excluded.fetched_at`)
        .run(book.isbn13, book.title, book.subtitle, book.publisher, book.published, book.pages, book.format,
          book.coverUrl, book.workKey, source, at);
      this.#db.prepare('DELETE FROM book_authors WHERE isbn13 = ?').run(book.isbn13);
      book.authors.forEach((author, i) => {
        this.saveAuthor(author);
        this.#db.prepare('INSERT OR IGNORE INTO book_authors VALUES (?,?,?)').run(book.isbn13, author.key, i);
      });
    });
  }

  saveAuthor({ key, name }: AuthorRef): void {
    this.#db.prepare(`INSERT INTO authors (key, name, sort_name) VALUES (?,?,?)
      ON CONFLICT (key) DO UPDATE SET name = excluded.name, sort_name = excluded.sort_name`).run(key, name, sortName(name));
  }

  follow(userId: string, key: string, followed: boolean): void {
    this.#db.prepare(followed ? 'INSERT OR IGNORE INTO follows VALUES (?,?)' : 'DELETE FROM follows WHERE user_id = ? AND author_key = ?').run(userId, key);
  }

  author(key: string): (AuthorRef & { bibliographyAt: string | null }) | null {
    const row = this.#db.prepare('SELECT * FROM authors WHERE key = ?').get(key) as Row | undefined;
    return row
      ? { key, name: String(row.name), bibliographyAt: row.bibliography_at as string | null }
      : null;
  }

  saveBibliography(authorKey: string, works: WorkRecord[], at: string): void {
    transaction(this.#db, () => {
      const work = this.#db.prepare(`INSERT INTO works (key,title,year,cover_id,editions) VALUES (?,?,?,?,?)
        ON CONFLICT (key) DO UPDATE SET title=excluded.title, year=excluded.year, cover_id=excluded.cover_id, editions=excluded.editions`);
      const link = this.#db.prepare('INSERT OR IGNORE INTO author_works VALUES (?,?)');
      this.#db.prepare('DELETE FROM author_works WHERE author_key = ?').run(authorKey);
      for (const w of works) {
        work.run(w.key, w.title, w.year, w.coverId, w.editions);
        link.run(authorKey, w.key);
      }
      this.#db.prepare('UPDATE authors SET bibliography_at = ? WHERE key = ?').run(at, authorKey);
    });
  }

  /** Authors you follow or have something from. */
  listAuthors(userId: string): AuthorSummary[] {
    // Starts from this person's own books and follows, not from every author anyone has ever looked up.
    const rows = this.#db.prepare(`SELECT a.key, a.name, MAX(m.followed) AS followed, SUM(m.have) AS have, SUM(m.want) AS want
      FROM (SELECT author_key, 0 AS followed, SUM(status = 'have') AS have, SUM(status = 'want') AS want
              FROM items WHERE user_id = ?1 AND author_key IS NOT NULL AND status IN ('have', 'want') GROUP BY author_key
            UNION ALL SELECT author_key, 1, 0, 0 FROM follows WHERE user_id = ?1) m
        JOIN authors a ON a.key = m.author_key
      GROUP BY a.key ORDER BY a.sort_name`).all(userId) as Row[];
    return rows.map((r) => ({
      key: String(r.key), name: String(r.name), have: Number(r.have), want: Number(r.want), followed: r.followed === 1,
    }));
  }

  authorDetail(userId: string, key: string): AuthorDetail | null {
    const author = this.author(key);
    if (!author) return null;
    const works = this.#db.prepare(`SELECT w.key, w.title, w.year, w.cover_id AS coverId, w.editions
      FROM author_works aw JOIN works w ON w.key = aw.work_key WHERE aw.author_key = ?
      ORDER BY w.year IS NULL, w.year, w.title`).all(key) as unknown as WorkRecord[];
    const byKey = new Map<string, AuthorWork>(
      works.map((w) => [w.key, { ...w, state: null, itemId: null, copies: 0 }]),
    );
    const items = this.#db.prepare(
      'SELECT id, isbn13, work_key, title, status FROM items WHERE user_id = ? AND (author_key = ? OR work_key IN (SELECT work_key FROM author_works WHERE author_key = ?))',
    ).all(userId, key, key) as Row[];
    for (const item of items) {
      // Books missing from the bibliography still belong on the author's shelf.
      const workKey = String(item.work_key ?? item.isbn13);
      const work = byKey.get(workKey)
        ?? { key: workKey, title: String(item.title), year: null, coverId: null, editions: 0, state: null, itemId: null, copies: 0 };
      const status = item.status as Status;
      if (status === 'have') work.copies++;
      if (work.state === null || RANK[status] < RANK[work.state]) { work.state = status; work.itemId = String(item.id); }
      byKey.set(workKey, work);
    }
    const followed = !!this.#db.prepare('SELECT 1 FROM follows WHERE user_id = ? AND author_key = ?').get(userId, key);
    return { key, name: author.name, followed, works: [...byKey.values()] };
  }

  workStates(userId: string, keys: string[]): Map<string, WorkState> {
    const rows = this.#db.prepare(
      'SELECT id, work_key, status FROM items WHERE user_id = ? AND work_key IN (SELECT value FROM json_each(?))',
    ).all(userId, JSON.stringify(keys)) as Row[];
    const states = new Map<string, WorkState>();
    for (const row of rows) {
      const key = String(row.work_key);
      const status = row.status as Status;
      const seen = states.get(key);
      const copies = (seen?.copies ?? 0) + (status === 'have' ? 1 : 0);
      const best = !seen || RANK[status] < RANK[seen.state] ? { state: status, itemId: String(row.id) } : seen;
      states.set(key, { ...best, copies });
    }
    return states;
  }
}

/** When a title has several entries, the most useful one to show wins. */
const RANK: Record<Status, number> = { have: 0, want: 1, sold: 2, skip: 3 };
