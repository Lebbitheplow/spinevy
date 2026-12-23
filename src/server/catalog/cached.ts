import type { ApiCache } from '../cache/apiCache.ts';
import type { Bibliography } from './ports.ts';

const tidy = (query: string) => query.trim().replace(/\s+/g, ' ').toLowerCase();

/** A search takes the best part of a second to come back, and marking one title used to run it all again. */
export class CachedBibliography implements Bibliography {
  readonly #inner: Bibliography;
  readonly #cache: ApiCache;
  constructor(inner: Bibliography, cache: ApiCache) { this.#inner = inner; this.#cache = cache; }

  searchAuthors(query: string) { return this.#cache.get(`authors:${tidy(query)}`, () => this.#inner.searchAuthors(query)); }
  searchWorks(query: string) { return this.#cache.get(`works:${tidy(query)}`, () => this.#inner.searchWorks(query)); }
  isbnFor(kind: 'lccn' | 'oclc' | 'edition', value: string) { return this.#cache.get(`isbn:${kind}:${value}`, () => this.#inner.isbnFor(kind, value)); }
  editions(workKey: string) { return this.#cache.get(`editions:${workKey}`, () => this.#inner.editions(workKey)); }
  // These two have tables of their own.
  worksByAuthor(authorKey: string) { return this.#inner.worksByAuthor(authorKey); }
  authorName(authorKey: string) { return this.#inner.authorName(authorKey); }
}
