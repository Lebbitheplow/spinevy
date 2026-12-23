import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { LinkKind, Person, User } from '../../shared/types.ts';
import { transaction, type Db } from '../db/database.ts';

type Row = Record<string, string | number | null>;
const digest = (token: string): string => createHash('sha256').update(token).digest('hex');
const toUser = (r: Row): User => ({
  id: String(r.id), username: String(r.username), role: r.role as User['role'], mustChangePassword: r.must_change === 1,
});

export interface Link { kind: LinkKind; userId: string | null; username: string | null }
/** Stands where a password hash would for someone who has not chosen one yet. It matches nothing, so nobody can sign in with it. */
export const INVITED = 'invited';

/** Session and link tokens are stored only as hashes, so a leaked database signs nobody in. */
export class AccountRepository {
  readonly #db: Db;
  constructor(db: Db) { this.#db = db; }

  count(): number { return Number((this.#db.prepare('SELECT COUNT(*) AS n FROM users').get() as Row).n); }

  credentials(username: string): { user: User; hash: string; disabled: boolean } | null {
    const row = this.#db.prepare('SELECT * FROM users WHERE username = ?').get(username) as Row | undefined;
    return row ? { user: toUser(row), hash: String(row.password), disabled: row.disabled === 1 } : null;
  }

  find(id: string): User | null {
    const row = this.#db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined;
    return row ? toUser(row) : null;
  }

  admin(): User | null {
    const row = this.#db.prepare(`SELECT * FROM users WHERE role = 'admin'`).get() as Row | undefined;
    return row ? toUser(row) : null;
  }

  people(): Person[] {
    const rows = this.#db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM items i WHERE i.user_id = u.id AND i.status = 'have') AS books,
        EXISTS (SELECT 1 FROM item_events e WHERE e.user_id = u.id) OR EXISTS (SELECT 1 FROM manual_prices m WHERE m.user_id = u.id) AS used
      FROM users u ORDER BY u.role, u.username`).all() as Row[];
    return rows.map((r) => ({ ...toUser(r), disabled: r.disabled === 1, invited: r.password === INVITED, books: Number(r.books),
      canDelete: r.role !== 'admin' && r.used === 0, createdAt: String(r.created_at) }));
  }

  /** Spends the setup link and creates the admin together, so the link can never be used twice. */
  createAdmin(token: string, username: string, password: string, now: Date): User | null {
    return transaction(this.#db, () => {
      if (this.link(token, now)?.kind !== 'setup' || this.admin()) return null;
      const user: User = { id: randomUUID(), username, role: 'admin', mustChangePassword: false };
      this.#insert(user, password, now);
      this.#db.prepare('DELETE FROM links WHERE token = ?').run(digest(token));
      return user;
    });
  }

  /** Temporary means someone else chose the password, so it has to be replaced at the first sign-in. */
  createMember(username: string, password: string, now: Date, temporary: boolean, id: string = randomUUID()): User | 'taken' {
    return transaction(this.#db, () => {
      if (this.credentials(username)) return 'taken';
      const user: User = { id, username, role: 'member', mustChangePassword: temporary };
      this.#insert(user, password, now);
      return user;
    });
  }

  #insert(user: User, password: string, now: Date): void {
    this.#db.prepare('INSERT INTO users (id, username, password, role, created_at, must_change) VALUES (?,?,?,?,?,?)')
      .run(user.id, user.username, password, user.role, now.toISOString(), user.mustChangePassword ? 1 : 0);
    if (user.role !== 'admin') return;
    // A library started before there were accounts belongs to whoever set the server up.
    for (const table of ['items', 'item_events', 'manual_prices', 'noted_values', 'follows']) {
      this.#db.prepare(`UPDATE ${table} SET user_id = ? WHERE user_id = ''`).run(user.id);
    }
  }

  resetFromLink(token: string, password: string, now: Date): User | null {
    return transaction(this.#db, () => {
      const link = this.link(token, now);
      if (link?.kind !== 'reset' || !link.userId) return null;
      this.#db.prepare('DELETE FROM links WHERE token = ?').run(digest(token));
      this.setPassword(link.userId, password, false);
      return this.find(link.userId);
    });
  }

  /** Changing a password signs out every device. */
  setPassword(userId: string, password: string, temporary: boolean): void {
    this.#db.prepare('UPDATE users SET password = ?, must_change = ? WHERE id = ?').run(password, temporary ? 1 : 0, userId);
    this.#db.prepare('DELETE FROM links WHERE user_id = ?').run(userId);
    this.endAllSessions(userId);
  }

  setDisabled(userId: string, disabled: boolean): void {
    this.#db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, userId);
    if (!disabled) return;
    this.endAllSessions(userId);
    this.#db.prepare('DELETE FROM links WHERE user_id = ?').run(userId);
  }

  /** Only for accounts that never held anything; a used one is turned off instead, so no library is lost. */
  removeUnused(userId: string): boolean {
    return transaction(this.#db, () => {
      if (!this.people().some((p) => p.id === userId && p.canDelete)) return false;
      this.#db.prepare('DELETE FROM follows WHERE user_id = ?').run(userId);
      this.#db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      return true;
    });
  }

  createLink(kind: LinkKind, userId: string | null, now: Date, expires: Date): string {
    const token = randomBytes(32).toString('base64url');
    // Each person has one working link at a time, the newest. Several people can be waiting on theirs at once.
    this.#db.prepare('DELETE FROM links WHERE user_id IS ? OR expires_at <= ?').run(userId, now.toISOString());
    this.#db.prepare('INSERT INTO links (token, kind, user_id, expires_at) VALUES (?,?,?,?)').run(digest(token), kind, userId, expires.toISOString());
    return token;
  }

  link(token: string, now: Date): Link | null {
    const row = this.#db.prepare(`SELECT l.kind, l.user_id, u.username FROM links l LEFT JOIN users u ON u.id = l.user_id
      WHERE l.token = ? AND l.expires_at > ? AND COALESCE(u.disabled, 0) = 0`).get(digest(token), now.toISOString()) as Row | undefined;
    return row ? { kind: row.kind as LinkKind, userId: row.user_id as string | null, username: row.username as string | null } : null;
  }

  startSession(userId: string, now: Date, expires: Date): string {
    const token = randomBytes(32).toString('base64url');
    this.#db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
    this.#db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(digest(token), userId, expires.toISOString());
    return token;
  }

  session(token: string, now: Date): { user: User; expires: Date } | null {
    const row = this.#db.prepare(`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > ? AND u.disabled = 0`).get(digest(token), now.toISOString()) as Row | undefined;
    return row ? { user: toUser(row), expires: new Date(String(row.expires_at)) } : null;
  }

  extendSession(token: string, expires: Date): void {
    this.#db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(expires.toISOString(), digest(token));
  }

  endSession(token: string): void { this.#db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(token)); }
  endAllSessions(userId: string): void { this.#db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); }
}
