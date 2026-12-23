import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { MIGRATIONS } from './migrations.ts';

export type Db = DatabaseSync;

/** Compiling a query costs more than running most of them, so each one is compiled once and reused. */
class Database extends DatabaseSync {
  readonly #compiled = new Map<string, StatementSync>();
  override prepare(sql: string): StatementSync {
    let statement = this.#compiled.get(sql);
    if (!statement) {
      // Library filters come in many shapes; past this many, start over rather than grow without end.
      if (this.#compiled.size >= 300) this.#compiled.clear();
      statement = super.prepare(sql);
      this.#compiled.set(sql, statement);
    }
    return statement;
  }
}

export function openDatabase(path: string): Db {
  // The folder holds password hashes and every backup, so nobody else on the machine gets to look inside.
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new Database(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
           PRAGMA busy_timeout = 4000; PRAGMA cache_size = -16000;`);
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const { user_version: at } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const path = db.location();
  // Upgrades rewrite tables, so keep a copy of a library that already has something in it.
  if (path && at > 0 && at < MIGRATIONS.length) {
    db.prepare('VACUUM INTO ?').run(`${path}.before-v${MIGRATIONS.length}-${Date.now()}`);
  }
  for (let v = at; v < MIGRATIONS.length; v++) {
    transaction(db, () => db.exec(`${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1};`));
  }
}

export function transaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
