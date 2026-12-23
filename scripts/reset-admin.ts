// For a forgotten admin password. Needs access to the server itself, which is the point.
// On an installed server, run it as root from /opt/spinevy/current; it reads the same /etc/spinevy.env the service does.
import { existsSync, statSync } from 'node:fs';
import { AccountRepository } from '../src/server/accounts/repository.ts';
import { AccountService } from '../src/server/accounts/service.ts';
import { loadConfig } from '../src/server/config.ts';
import { openDatabase } from '../src/server/db/database.ts';

const config = loadConfig(process.env);
if (!existsSync(config.dbPath)) {
  console.error(`There is no library at ${config.dbPath}. Run this where Spinevy runs, with the same settings.`);
  process.exit(1);
}
// Root acts as whoever owns the library, so nothing is left beside it that the service cannot open.
const owner = statSync(config.dbPath);
if (process.getuid?.() === 0 && owner.uid !== 0) { process.setgid!(owner.gid); process.setuid!(owner.uid); }
const db = openDatabase(config.dbPath);
const link = new AccountService(new AccountRepository(db)).adminResetLink();
console.log(link
  ? `New password for ${link.username}, good for one day:\n${config.publicUrl ?? `http://localhost:${config.port}`}/join#${link.token}`
  : 'There is no admin account yet. Start Spinevy and use the link it prints.');
db.close();
