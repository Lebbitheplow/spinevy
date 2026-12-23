import type { SourceStatus } from '../shared/types.ts';
import { AccountRepository } from './accounts/repository.ts';
import type { AuthOptions } from './accounts/routes.ts';
import { AccountService } from './accounts/service.ts';
import { createApi } from './app.ts';
import { ApiCache } from './cache/apiCache.ts';
import { Pace } from './cache/pace.ts';
import { CachedBibliography } from './catalog/cached.ts';
import { GoogleBooks } from './catalog/googleBooks.ts';
import { OpenLibrary } from './catalog/openLibrary.ts';
import type { BookSource } from './catalog/ports.ts';
import { CatalogRepository } from './catalog/repository.ts';
import { CatalogService } from './catalog/service.ts';
import type { Config } from './config.ts';
import { CoverService } from './covers/service.ts';
import { openDatabase } from './db/database.ts';
import { DEMO_USER, SamplePrices } from './demo/demo.ts';
import type { Fetcher } from './http.ts';
import { BooksRunShop, BooksRunSource } from './pricing/booksrun.ts';
import { EbaySource } from './pricing/ebay.ts';
import type { PriceSource } from './pricing/ports.ts';
import { PriceRepository } from './pricing/repository.ts';
import { PricingService } from './pricing/service.ts';
import { RecommendRepository } from './recommend/repository.ts';
import { RecommendService } from './recommend/service.ts';

export function compose(
  config: Config, clientAddress: AuthOptions['clientAddress'], fetcher: Fetcher = fetch, accountLog: (line: string) => void = () => {},
) {
  const db = openDatabase(config.dbPath);
  const openLibrary = new OpenLibrary(fetcher);
  const books: BookSource[] = [openLibrary];
  if (config.googleBooksKey) books.push(new GoogleBooks(config.googleBooksKey, fetcher));

  const prices: PriceSource[] = [];
  if (config.demo) prices.push(new SamplePrices());
  else {
    if (config.ebay) prices.push(new EbaySource(config.ebay, fetcher));
    if (config.booksrunKey) prices.push(new BooksRunShop(config.booksrunKey, fetcher), new BooksRunSource(config.booksrunKey, fetcher));
  }
  const sources: SourceStatus[] = [
    { id: 'ebay', label: 'eBay', connected: !!config.ebay, gives: 'Lowest, typical and highest asking price in each condition' },
    { id: 'booksrun', label: 'BooksRun', connected: !!config.booksrunKey, gives: 'What copies sell for there, and what it would pay you in cash' },
    { id: 'googlebooks', label: 'Google Books', connected: !!config.googleBooksKey, gives: 'Details for books Open Library is missing' },
  ];

  const cache = new ApiCache(db);
  const catalogRepo = new CatalogRepository(db);
  const catalog = new CatalogService(catalogRepo, books, new CachedBibliography(openLibrary, cache));
  const pricing = new PricingService(new PriceRepository(db), prices);
  const covers = new CoverService({ dir: config.coverDir, fetcher });
  const recommend = new RecommendService(new RecommendRepository(db), openLibrary, cache, new Pace(), catalogRepo);
  const accountRepo = new AccountRepository(db);
  const accounts = new AccountService(accountRepo, () => new Date(), accountLog);
  // The demo skips signing in. Its stand-in account has no usable password.
  if (config.demo && !accountRepo.find(DEMO_USER.id)) accountRepo.createMember(DEMO_USER.username, 'none', new Date(), false, DEMO_USER.id);
  const app = createApi({
    db, accounts, catalog, catalogRepo, pricing, covers, recommend, status: { demo: config.demo, sources },
    auth: { publicUrl: config.publicUrl, clientAddress, demoUser: config.demo ? DEMO_USER : null },
  });
  return { app, db, accounts, catalog, pricing, recommend };
}
