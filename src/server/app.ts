import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { CODE_MESSAGES, parseCode } from '../shared/isbn.ts';
import { CONDITIONS, STATUSES, type AppStatus, type Book } from '../shared/types.ts';
import { accounts, type AuthOptions } from './accounts/routes.ts';
import { AccountError, type AccountService } from './accounts/service.ts';
import type { CatalogRepository } from './catalog/repository.ts';
import type { CatalogService } from './catalog/service.ts';
import { localAuthorKey } from './catalog/openLibrary.ts';
import type { CoverService, CoverSize } from './covers/service.ts';
import type { Db } from './db/database.ts';
import { Memo } from './db/memo.ts';
import { UpstreamError } from './http.ts';
import { toCsv } from './inventory/csv.ts';
import { InventoryRepository, SORTS, type Sort } from './inventory/repository.ts';
import { InventoryService } from './inventory/service.ts';
import type { PricingService } from './pricing/service.ts';
import type { RecommendService } from './recommend/service.ts';
import { BadRequest, body, check, NotFound, type Env } from './request.ts';

export interface Deps {
  db: Db; accounts: AccountService; auth: AuthOptions;
  catalog: CatalogService; catalogRepo: CatalogRepository; pricing: PricingService; covers: CoverService; recommend: RecommendService; status: AppStatus;
  now?: () => Date;
}

const cents = z.number().int().min(0).max(100_000_000);
const text = (max: number) => z.string().trim().max(max);
const key = z.string().max(120).regex(/^(OL\d+[AWM]|local-[\p{L}\p{N}-]*)$/u);
const workKey = z.string().regex(/^OL\d{1,12}W$/, 'That is not a title.');
const condition = z.enum(CONDITIONS);
const status = z.enum(STATUSES);

const newItem = z.strictObject({
  isbn13: z.string().nullable().default(null), workKey: key.nullable().default(null),
  title: text(500).min(1).optional(), authorKey: key.nullable().default(null), authorName: text(200).default(''),
  coverUrl: z.url({ protocol: /^https$/ }).nullable().default(null),
  status, condition: condition.nullable().default(null), paidCents: cents.nullable().default(null),
  targetCents: cents.nullable().default(null), location: text(120).default(''), notes: text(2000).default(''),
});
const itemChanges = z.strictObject({
  status, condition: condition.nullable(), paidCents: cents.nullable(), soldCents: cents.nullable(),
  targetCents: cents.nullable(), location: text(120), notes: text(2000),
}).partial();
const shuffle = z.coerce.number().int().min(0).max(1_000_000).default(0);
const manualBook = z.strictObject({ title: text(500).min(1), author: text(200).default('') });
const manualPrice = z.strictObject({ condition, kind: z.enum(['ask', 'sold']), cents: cents.min(1), place: text(120).default('') });
const listQuery = z.object({
  status: status.optional(), author: key.optional(), q: text(200).optional(),
  sort: z.enum(Object.keys(SORTS) as [Sort, ...Sort[]]).default('author'),
  limit: z.coerce.number().int().min(1).max(200).default(60), offset: z.coerce.number().int().min(0).default(0),
});

export function createApi(deps: Deps): Hono<Env> {
  const { catalog, catalogRepo, pricing, covers } = deps;
  const memo = new Memo(deps.db);
  const auth = accounts(deps.accounts, deps.auth);
  const library = (c: Context<Env>) => new InventoryRepository(deps.db, c.get('user').id);
  const me = (c: Context<Env>) => c.get('user').id;
  const now = deps.now ?? (() => new Date());
  const app = new Hono<Env>();

  const isbnParam = (c: Context): string => {
    const parsed = parseCode(c.req.param('isbn') ?? '');
    if (!parsed.ok) throw new BadRequest(CODE_MESSAGES[parsed.reason]);
    return parsed.isbn13;
  };
  const requireBook = async (isbn13: string): Promise<Book> => {
    const book = await catalog.lookup(isbn13);
    if (!book) throw new NotFound('No catalog has this ISBN. You can add the title yourself.');
    return book;
  };
  const lookup = (c: Context<Env>, book: Book) => ({ book, items: library(c).forBook(book.isbn13, book.workKey) });

  app.use(secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'", "'wasm-unsafe-eval'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'https:', 'data:', 'blob:'], fontSrc: ["'self'", 'data:'], connectSrc: ["'self'"],
      objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"],
    },
    // Only when hosted at an https address: a browser that has seen this refuses plain http there from then on.
    strictTransportSecurity: deps.auth.publicUrl?.startsWith('https:') ? 'max-age=31536000' : false,
    // Cover images and price links must not tell other sites where this library lives.
    referrerPolicy: 'same-origin',
  }));
  // Other websites open in the same browser must not be able to change the library.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    if (c.req.method !== 'GET' && origin && origin !== deps.auth.publicUrl && URL.parse(origin)?.host !== c.req.header('host')) {
      return c.json({ error: 'Cross-site request refused.' }, 403);
    }
    await next();
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  });

  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'That is too much data.' }, 413) }));

  app.route('/api/auth', auth.open);
  // Everything registered below this line needs a signed-in person.
  app.use('/api/*', auth.requireUser);
  app.post('/api/password', auth.password);
  // And everything below this one needs a password they chose themselves.
  app.use('/api/*', auth.requireOwnPassword);
  app.route('/api/people', auth.people);

  app.get('/api/status', (c) => c.json(deps.status));

  app.get('/api/covers/:id{[0-9]{1,10}}/:size{[ML]}', async (c) => {
    const result = await covers.get(Number(c.req.param('id')), c.req.param('size') as CoverSize);
    if (result.kind === 'found') {
      // A cover number always means the same picture, so a browser never needs to ask twice.
      return c.body(result.image, 200, {
        'Content-Type': result.image[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable',
      });
    }
    return c.json({ error: 'No cover.' }, result.kind === 'missing' ? 404 : 504);
  });

  app.get('/api/books/:isbn', async (c) => {
    const book = await requireBook(isbnParam(c));
    covers.warm(book.coverUrl);
    return c.json(lookup(c, book));
  });
  app.post('/api/books/:isbn', async (c) => {
    const isbn13 = isbnParam(c);
    const { title, author } = await body(c, manualBook);
    const book: Book = {
      isbn13, title, subtitle: null, authors: author ? [{ key: localAuthorKey(author), name: author }] : [],
      publisher: null, published: null, pages: null, format: null, coverUrl: null, workKey: null,
    };
    // The catalog is shared, so a typed-in title must never stand in for a book the real catalogs know.
    // When they cannot be reached there is no telling, and the title is taken as given.
    if (await catalog.lookup(isbn13).catch(() => null)) throw new BadRequest('This book is already in the catalog.');
    catalogRepo.saveBook(book, 'manual', now().toISOString());
    return c.json(lookup(c, book), 201);
  });
  app.get('/api/books/:isbn/prices', async (c) =>
    c.json(await pricing.pricesFor(me(c), await requireBook(isbnParam(c)), c.req.query('refresh') === '1')));
  app.post('/api/books/:isbn/prices', async (c) => {
    const book = await requireBook(isbnParam(c));
    pricing.note(me(c), book.isbn13, await body(c, manualPrice));
    return c.json({ ok: true }, 201);
  });
  app.delete('/api/books/:isbn/prices/:id', (c) => {
    if (!pricing.removeNote(me(c), isbnParam(c), Number(c.req.param('id')))) throw new NotFound('That price is already gone.');
    return c.json({ ok: true });
  });

  app.get('/api/items', (c) => {
    const { q, ...query } = check(listQuery, c.req.query());
    return c.json(library(c).list({ ...query, ...(q ? { text: q } : {}) }));
  });
  app.get('/api/items/stats', (c) => c.json(memo.get(`stats ${me(c)}`, () => library(c).stats())));
  app.get('/api/items/places', (c) => c.json(library(c).places()));
  app.get('/api/items/export', (c) => {
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="spinevy-${now().toISOString().slice(0, 10)}.csv"`);
    return c.body(`\uFEFF${toCsv(library(c).list({ sort: 'author', limit: -1, offset: 0 }).items)}`);
  });
  app.post('/api/items', async (c) => {
    const { title, isbn13, ...rest } = await body(c, newItem);
    if (isbn13) {
      const parsed = parseCode(isbn13);
      if (!parsed.ok) throw new BadRequest(CODE_MESSAGES[parsed.reason]);
      const book = await requireBook(parsed.isbn13);
      const author = book.authors[0];
      return c.json(new InventoryService(library(c)).shelve({
        ...rest, isbn13: book.isbn13, workKey: book.workKey, title: book.title,
        authorKey: author?.key ?? null, authorName: author?.name ?? '', coverUrl: book.coverUrl,
      }), 201);
    }
    if (!rest.workKey || !title) throw new BadRequest('A title without an ISBN needs a work key.');
    // Keep the author on file so the title shows up under them.
    if (rest.authorKey && rest.authorName && !catalogRepo.author(rest.authorKey)) {
      catalogRepo.saveAuthor({ key: rest.authorKey, name: rest.authorName });
    }
    return c.json(new InventoryService(library(c)).shelve({ ...rest, isbn13: null, title }), 201);
  });
  app.patch('/api/items/:id', async (c) => {
    const item = library(c).change(c.req.param('id'), await body(c, itemChanges));
    if (!item) throw new NotFound('That entry no longer exists.');
    return c.json(item);
  });
  app.delete('/api/items/:id', (c) => {
    if (!library(c).remove(c.req.param('id'))) throw new NotFound('That entry no longer exists.');
    return c.json({ ok: true });
  });
  app.post('/api/items/:id/restore', (c) => {
    const item = library(c).restore(c.req.param('id'));
    if (!item) throw new NotFound('Nothing to restore.');
    return c.json(item);
  });

  app.get('/api/recommendations', (c) => c.json(deps.recommend.get(me(c), check(shuffle, c.req.query('shuffle')))));

  app.get('/api/authors', (c) => c.json(memo.get(`authors ${me(c)}`, () => catalogRepo.listAuthors(me(c)))));
  app.get('/api/authors/:key', async (c) => {
    const author = await catalog.author(me(c), check(key, c.req.param('key')), c.req.query('refresh') === '1');
    if (!author) throw new NotFound('No author found.');
    return c.json(author);
  });
  app.post('/api/authors/:key/follow', async (c) => {
    const { followed } = await body(c, z.strictObject({ followed: z.boolean() }));
    const id = check(key, c.req.param('key'));
    if (!catalogRepo.author(id)) throw new NotFound('No author found.');
    catalogRepo.follow(me(c), id, followed);
    return c.json({ ok: true });
  });
  app.get('/api/search', async (c) => {
    const q = check(text(200).min(2), c.req.query('q') ?? '');
    return c.json(await catalog.search(me(c), q));
  });
  app.get('/api/works/:key/editions', async (c) => {
    const found = await catalog.editions(check(workKey, c.req.param('key')));
    if (!found) throw new NotFound('No catalog has this title.');
    return c.json(found);
  });

  app.all('/api/*', (c) => c.json({ error: 'No such endpoint.' }, 404));
  app.onError((error, c) => {
    if (error instanceof BadRequest) return c.json({ error: error.message }, 400);
    if (error instanceof AccountError) return c.json({ error: error.message }, error.status);
    if (error instanceof NotFound) return c.json({ error: error.message }, 404);
    if (error instanceof UpstreamError) return c.json({ error: error.message }, 502);
    console.error(error);
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });
  return app;
}
