import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../src/server/accounts/repository.ts';
import { AccountService } from '../src/server/accounts/service.ts';
import { compose } from '../src/server/compose.ts';
import { openDatabase } from '../src/server/db/database.ts';
import { MIGRATIONS } from '../src/server/db/migrations.ts';
import { InventoryRepository } from '../src/server/inventory/repository.ts';
import { BOOK } from './fixtures.ts';

// Real hashing is slow by design; tests/passwords.test.ts covers it.
vi.mock('../src/server/accounts/passwords.ts', () => {
  const quick = async (password: string) => createHash('sha256').update(password).digest('hex');
  return { hashPassword: quick, verifyPassword: async (password: string, stored: string) => (await quick(password)) === stored };
});

const PASSWORD = 'correct horse battery';
/** What a person changes to after signing in on the password the admin gave them. */
const OWN = 'their very own words';
let system: ReturnType<typeof compose>;
let address = '10.0.0.1';

class Client {
  cookie = '';
  setCookie = '';
  async call(method: string, path: string, body?: unknown) {
    const res = await system.app.request(`/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', Cookie: this.cookie }, ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const set = res.headers.get('set-cookie');
    if (set) { this.setCookie = set; this.cookie = set.split(';')[0]!; }
    return { status: res.status, body: (await res.json()) as any };
  }
  login(username: string, password = PASSWORD) { return this.call('POST', '/auth/login', { username, password }); }
}

const start = (publicUrl: string | null = null) => compose({
  host: '', port: 1, dbPath: ':memory:', coverDir: join(tmpdir(), 'spinevy-test-covers'), demo: false, ebay: null, booksrunKey: null, googleBooksKey: null, publicUrl, trustedProxy: null,
}, () => address, (async () => Response.json({}, { status: 404 })) as unknown as typeof fetch);

let admin: Client;
beforeEach(async () => {
  address = '10.0.0.1';
  system = start();
  admin = new Client();
  await admin.call('POST', '/auth/join', { token: system.accounts.setupLink(), username: 'Boss', password: PASSWORD });
});
/** Invites someone and follows their link, the way a new person joins. */
const addPerson = async (username: string) => {
  const { user, token } = (await admin.call('POST', '/people', { username })).body;
  const client = new Client();
  await client.call('POST', '/auth/join', { token, password: OWN });
  return { id: user.id as string, client };
};

describe('setting up', () => {
  it('makes one admin, once, from the console link', async () => {
    system = start();
    const token = system.accounts.setupLink()!;
    const first = new Client();
    expect((await first.call('POST', '/auth/join', { token, username: 'me', password: 'short' })).status).toBe(400);
    expect((await first.call('POST', '/auth/join', { token, username: 'me', password: PASSWORD })).body.user).toMatchObject({ username: 'me', role: 'admin' });
    expect((await new Client().call('POST', '/auth/join', { token, username: 'thief', password: PASSWORD })).status).toBe(400);
    expect(system.accounts.setupLink()).toBeNull();
  });
  it('lets the server console reset a forgotten admin password', async () => {
    const { token } = system.accounts.adminResetLink()!;
    expect((await new Client().call('POST', '/auth/join', { token, password: 'a brand new one' })).status).toBe(200);
    expect((await admin.call('GET', '/items')).status).toBe(401);
    expect((await new Client().login('boss', 'a brand new one')).status).toBe(200);
  });
});

describe('signing in', () => {
  it('guards every endpoint', async () => {
    const stranger = new Client();
    for (const [method, path] of [['GET', '/status'], ['GET', '/items'], ['GET', '/items/export'], ['GET', '/items/stats'], ['GET', '/authors'],
      ['GET', '/books/9780307743657'], ['GET', '/search?q=king'], ['GET', '/people'], ['POST', '/people'], ['POST', '/password'], ['DELETE', '/items/x']] as const) {
      expect((await stranger.call(method, path)).status, `${method} ${path}`).toBe(401);
    }
  });
  it('gives the same answer for a wrong name and a wrong password', async () => {
    const wrongName = await new Client().login('nobody');
    const wrongPassword = await new Client().login('boss', 'not the password');
    expect(wrongName).toEqual(wrongPassword);
    expect(wrongName.status).toBe(401);
  });
  it('slows down guessing, without locking the real person out elsewhere', async () => {
    const guesses = await Promise.all(Array.from({ length: 12 }, () => new Client().login('boss', 'guess guess')));
    expect(guesses.filter((g) => g.status === 429)).toHaveLength(4);
    expect((await new Client().login('boss')).status).toBe(429);
    address = '10.0.0.2';
    expect((await new Client().login('boss')).status).toBe(200);
  });
  it('never counts a good sign-in against the people sharing an address', async () => {
    for (let i = 0; i < 45; i++) expect((await new Client().login('boss')).status).toBe(200);
  });
  it('counts one IPv6 network as one visitor, however many addresses it uses', async () => {
    for (let i = 1; i <= 8; i++) {
      address = `2001:db8:1:2::${i.toString(16)}`;
      expect((await new Client().login('boss', 'guess guess')).status).toBe(401);
    }
    address = '2001:db8:1:2:aaaa:bbbb:cccc:dddd';
    expect((await new Client().login('boss')).status).toBe(429);
    address = '2001:db8:1:3::1';
    expect((await new Client().login('boss')).status).toBe(200);
  });
  it('really signs out, and a password change drops other devices', async () => {
    const other = new Client();
    await other.login('BOSS');
    expect((await admin.call('POST', '/password', { current: 'wrong wrong', next: 'another long one' })).status).toBe(400);
    expect((await admin.call('POST', '/password', { current: PASSWORD, next: 'another long one' })).status).toBe(200);
    expect((await admin.call('GET', '/items')).status).toBe(200);
    expect((await other.call('GET', '/items')).status).toBe(401);
    const kept = admin.cookie;
    await admin.call('POST', '/auth/logout');
    admin.cookie = kept;
    expect((await admin.call('GET', '/items')).status).toBe(401);
  });
  it('hides the cookie from scripts, and locks it to HTTPS when hosted', async () => {
    expect(admin.setCookie).toMatch(/^spinevy=.*HttpOnly.*SameSite=Strict/);
    expect((await system.app.request('/api/auth/me')).headers.get('strict-transport-security')).toBeNull();
    system = start('https://books.example.com');
    const hosted = new Client();
    await hosted.call('POST', '/auth/join', { token: system.accounts.setupLink(), username: 'boss', password: PASSWORD });
    expect(hosted.setCookie).toMatch(/^__Host-spinevy=.*Secure/);
    expect((await system.app.request('/api/auth/me')).headers.get('strict-transport-security')).toMatch(/max-age=\d{8}/);
  });
  it('expires after 30 idle days and stores no usable tokens', async () => {
    let clock = new Date('2026-01-01');
    const db = openDatabase(':memory:');
    const service = new AccountService(new AccountRepository(db), () => clock);
    const { token } = await service.accept(service.setupLink()!, 'me', PASSWORD);
    clock = new Date('2026-01-20');
    expect(service.session(token)!.renewed).toBe(true);
    clock = new Date('2026-02-15');
    expect(service.session(token)).not.toBeNull();
    clock = new Date('2026-03-20');
    expect(service.session(token)).toBeNull();
    expect(JSON.stringify([db.prepare('SELECT * FROM users').all(), db.prepare('SELECT * FROM sessions').all()])).not.toMatch(new RegExp(`${token}|${PASSWORD}`));
  });
});

describe('managing people', () => {
  it('is for the admin only', async () => {
    const { client, id } = await addPerson('sam');
    expect((await client.call('GET', '/people')).status).toBe(403);
    expect((await client.call('POST', '/people', { username: 'mole' })).status).toBe(403);
    expect((await client.call('POST', `/people/${id}/link`)).status).toBe(403);
    expect((await client.call('POST', `/people/${id}/password`, { password: PASSWORD })).status).toBe(403);
    expect((await admin.call('POST', '/people', { username: 'Sam' })).body.error).toMatch(/taken/);
  });
  it('turns accounts off and on, and sets new passwords', async () => {
    const { client, id } = await addPerson('sam');
    await admin.call('PATCH', `/people/${id}`, { disabled: true });
    expect((await client.call('GET', '/items')).status).toBe(401);
    expect((await client.login('sam', OWN)).status).toBe(403);
    await admin.call('PATCH', `/people/${id}`, { disabled: false });
    await admin.call('POST', `/people/${id}/password`, { password: 'replacement one' });
    expect((await client.login('sam')).status).toBe(401);
    expect((await client.login('sam', 'replacement one')).status).toBe(200);
  });
  it('makes a person replace a password the admin picked, before anything else', async () => {
    const { id } = await addPerson('kim');
    await admin.call('POST', `/people/${id}/password`, { password: PASSWORD });
    const kim = new Client();
    expect((await kim.login('kim', OWN)).status).toBe(401);
    expect((await kim.login('kim')).body.user.mustChangePassword).toBe(true);
    for (const [method, path] of [['GET', '/items'], ['GET', '/items/export'], ['GET', '/status'], ['POST', '/items'], ['GET', '/people']] as const) {
      expect((await kim.call(method, path)).status, `${method} ${path}`).toBe(403);
    }
    expect((await kim.call('POST', '/password', { current: PASSWORD, next: PASSWORD })).body.error).toMatch(/not been using/);
    expect((await admin.call('GET', '/people')).body.find((p: { username: string }) => p.username === 'kim').mustChangePassword).toBe(true);
    expect((await kim.call('POST', '/password', { current: PASSWORD, next: 'kim picked this one' })).status).toBe(200);
    expect((await kim.call('GET', '/items')).status).toBe(200);
    expect((await kim.call('GET', '/auth/me')).body.user.mustChangePassword).toBe(false);
  });
  it('invites a person with a link that lets them choose their own password, once', async () => {
    const invited = (await admin.call('POST', '/people', { username: 'Kim', password: 'not accepted here' }));
    expect(invited.status).toBe(400);
    const { user, token } = (await admin.call('POST', '/people', { username: 'Kim' })).body;
    expect(user).toMatchObject({ username: 'kim', role: 'member', mustChangePassword: false });
    const listed = async () => (await admin.call('GET', '/people')).body.find((p: { username: string }) => p.username === 'kim');
    expect(await listed()).toMatchObject({ invited: true, canDelete: true });
    // Until the link is used there is no password that works, not even the placeholder.
    for (const guess of ['invited', '', PASSWORD]) expect((await new Client().login('kim', guess)).status).toBe(401);

    const kim = new Client();
    expect((await kim.call('POST', '/auth/link', { token })).body).toEqual({ kind: 'reset', username: 'kim' });
    expect((await kim.call('POST', '/auth/join', { token, password: 'short' })).status).toBe(400);
    expect((await kim.call('POST', '/auth/join', { token, password: OWN })).body.user).toMatchObject({ username: 'kim', role: 'member' });
    expect((await kim.call('GET', '/items')).status).toBe(200);
    expect((await kim.call('GET', '/people')).status).toBe(403);
    expect(await listed()).toMatchObject({ invited: false });
    expect((await new Client().call('POST', '/auth/join', { token, password: 'someone else got it' })).status).toBe(400);
    expect((await new Client().login('kim', OWN)).status).toBe(200);
  });
  it('keeps several invitations open at once, and replaces or withdraws one without touching the rest', async () => {
    const [ann, bob, cat] = await Promise.all(['ann', 'bob', 'cat'].map(async (username) => (await admin.call('POST', '/people', { username })).body));
    const again = (await admin.call('POST', `/people/${bob.user.id}/link`)).body.token;
    expect((await new Client().call('POST', '/auth/link', { token: bob.token })).status).toBe(400);
    expect((await new Client().call('POST', '/auth/link', { token: again })).body.username).toBe('bob');
    await admin.call('DELETE', `/people/${cat.user.id}`);
    expect((await new Client().call('POST', '/auth/join', { token: cat.token, password: OWN })).status).toBe(400);
    expect((await new Client().call('POST', '/auth/join', { token: ann.token, password: OWN })).status).toBe(200);
    // The console's own links are separate from invitations.
    const reset = system.accounts.adminResetLink()!.token;
    expect((await new Client().call('POST', '/auth/join', { token: again, password: OWN })).status).toBe(200);
    expect((await new Client().call('POST', '/auth/link', { token: reset })).body.username).toBe('boss');
    expect((await admin.call('POST', `/people/${(await admin.call('GET', '/people')).body[0].id}/link`)).status).toBe(400);
  });
  it('stops an invitation working when the account is turned off or the week is up', async () => {
    const { user, token } = (await admin.call('POST', '/people', { username: 'kim' })).body;
    await admin.call('PATCH', `/people/${user.id}`, { disabled: true });
    await admin.call('PATCH', `/people/${user.id}`, { disabled: false });
    expect((await new Client().call('POST', '/auth/join', { token, password: OWN })).status).toBe(400);

    let clock = new Date('2026-01-01');
    const service = new AccountService(new AccountRepository(openDatabase(':memory:')), () => clock);
    await service.accept(service.setupLink()!, 'me', PASSWORD);
    const late = service.invite('kim').token;
    clock = new Date('2026-01-07T23:00:00Z');
    expect(service.link(late).username).toBe('kim');
    clock = new Date('2026-01-08T01:00:00Z');
    expect(() => service.link(late)).toThrow(/expired/);
  });
  it('refuses a password built on the username', async () => {
    const { token } = (await admin.call('POST', '/people', { username: 'samantha' })).body;
    expect((await new Client().call('POST', '/auth/join', { token, password: 'Samantha-2026!' })).body.error).toMatch(/username/);
    expect((await new Client().call('POST', '/auth/join', { token, password: OWN })).status).toBe(200);
    expect((await admin.call('POST', '/password', { current: PASSWORD, next: 'boss boss boss boss' })).body.error).toMatch(/username/);
  });
  it('deletes only accounts with nothing in them, and never the admin', async () => {
    const [{ id }, { id: used, client }] = [await addPerson('typo'), await addPerson('sam')];
    await client.call('POST', '/items', { workKey: 'OL1W', title: 'Book', status: 'have' });
    expect((await admin.call('DELETE', `/people/${used}`)).status).toBe(400);
    expect((await admin.call('DELETE', `/people/${id}`)).status).toBe(200);
    const people = (await admin.call('GET', '/people')).body;
    expect(people.map((p: { username: string }) => p.username)).toEqual(['boss', 'sam']);
    expect((await admin.call('PATCH', `/people/${people[0].id}`, { disabled: true })).status).toBe(400);
  });
});

it('keeps each library private', async () => {
  const { client: sam } = await addPerson('sam');
  await admin.call('POST', '/books/9780307743657', { title: 'The Shining', author: 'Stephen King' });
  const mine = (await admin.call('POST', '/items', { isbn13: '9780307743657', status: 'have', notes: 'secret' })).body;
  await admin.call('POST', '/books/9780307743657/prices', { condition: 'good', kind: 'sold', cents: 700, place: 'fair' });
  const authorKey = mine.authorKey as string;
  await admin.call('POST', `/authors/${authorKey}/follow`, { followed: true });

  expect((await sam.call('GET', '/items')).body.total).toBe(0);
  expect((await sam.call('GET', '/items/stats')).body).toMatchObject({ have: 0, valueCents: 0 });
  expect((await sam.call('GET', '/books/9780307743657')).body.items).toEqual([]);
  expect((await sam.call('GET', '/books/9780307743657/prices')).body.manual).toEqual([]);
  expect((await sam.call('GET', '/authors')).body).toEqual([]);
  expect((await sam.call('GET', `/authors/${authorKey}`)).body).toMatchObject({ followed: false, works: [] });
  const note = (await admin.call('GET', '/books/9780307743657/prices')).body.manual[0].id;
  for (const [method, path, body] of [['PATCH', `/items/${mine.id}`, { notes: 'x' }], ['DELETE', `/items/${mine.id}`], ['DELETE', `/books/9780307743657/prices/${note}`]] as const) {
    expect((await sam.call(method, path, body)).status).toBe(404);
  }
  const his = (await sam.call('POST', '/items', { isbn13: '9780307743657', status: 'have' })).body;
  expect(his.valueCents).toBeNull();
  await admin.call('DELETE', `/items/${mine.id}`);
  expect((await sam.call('POST', `/items/${mine.id}/restore`)).status).toBe(404);
  expect((await admin.call('POST', `/items/${mine.id}/restore`)).body).toMatchObject({ notes: 'secret', valueCents: 700 });
});

it('upgrades a library from before accounts, backs it up, and gives it to the admin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spinevy-'));
  try {
    const path = join(dir, 'old.db');
    const old = new DatabaseSync(path);
    old.exec(`${MIGRATIONS[0]}; PRAGMA user_version = 1;`);
    old.exec(`INSERT INTO books (isbn13,title,source,fetched_at) VALUES ('${BOOK.isbn13}','The Shining','x','x');
      INSERT INTO authors VALUES ('OL1A','A','a',1,NULL);
      INSERT INTO manual_prices (isbn13,condition,kind,cents,place,seen_at) VALUES ('${BOOK.isbn13}','good','ask',400,'','x'),('${BOOK.isbn13}','good','ask',900,'','x'),('${BOOK.isbn13}','good','ask',600,'','x');
      INSERT INTO current_values VALUES ('${BOOK.isbn13}','good',400,600);`);
    const data = { id: 'i1', isbn13: BOOK.isbn13, workKey: null, title: 'The Shining', authorKey: 'OL1A', authorName: 'A', coverUrl: null, status: 'have',
      condition: 'good', paidCents: 1, soldCents: null, targetCents: null, location: '', notes: '', addedAt: '2026' };
    old.prepare(`INSERT INTO item_events (item_id,type,data,at) VALUES ('i1','ItemAdded',?,'2026')`).run(JSON.stringify(data));
    old.exec(`INSERT INTO items VALUES ('i1','${BOOK.isbn13}',NULL,'The Shining','shining','OL1A','A','a',NULL,'have','good',1,NULL,NULL,'','','2026','2026')`);
    old.close();

    const db = openDatabase(path);
    const accounts = new AccountService(new AccountRepository(db));
    const { user } = await accounts.accept(accounts.setupLink()!, 'me', PASSWORD);
    const library = new InventoryRepository(db, user.id);
    expect(library.get('i1')).toMatchObject({ title: 'The Shining', valueCents: 600, lowestCents: 400 });
    library.rebuild();
    expect(library.list({ sort: 'title', limit: 5, offset: 0 }).total).toBe(1);
    expect(db.prepare('SELECT user_id FROM follows').get()).toEqual({ user_id: user.id });
    db.close();
    expect(readdirSync(dir).filter((f) => f.includes('.before-'))).toHaveLength(1);
    openDatabase(path).close();
    expect(readdirSync(dir).filter((f) => f.includes('.before-'))).toHaveLength(1);
  } finally { rmSync(dir, { recursive: true }); }
});
