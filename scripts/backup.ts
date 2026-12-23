// Writes a consistent copy of the live database, then keeps the newest 14.
import { chmodSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/server/config.ts';

const KEEP = 14;
const { dbPath } = loadConfig(process.env);
const dir = process.env.BACKUP_DIR || 'data/backups';
mkdirSync(dir, { recursive: true });
const file = join(dir, `spinevy-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
const db = new DatabaseSync(dbPath, { readOnly: true });
db.prepare('VACUUM INTO ?').run(file);
db.close();
chmodSync(file, 0o600);
const copy = new DatabaseSync(file, { readOnly: true });
const { integrity_check: health } = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
copy.close();
if (health !== 'ok') { rmSync(file); throw new Error(`Backup failed its check: ${health}`); }
const old = readdirSync(dir).filter((f) => /^spinevy-.*\.db$/.test(f)).sort().slice(0, -KEEP);
for (const f of old) rmSync(join(dir, f));
console.log(`Backed up to ${file}`);
