import { parseBookId } from '../../shared/ids.ts';
import type { AuthorDetail, Book, Edition, SearchResults, WorkEditions, WorkHit } from '../../shared/types.ts';
import type { Bibliography, BookSource } from './ports.ts';
import type { CatalogRepository } from './repository.ts';

const BIBLIOGRAPHY_TTL = 30 * 86_400_000;
const RECHECK_AFTER = 60_000;
const REPAIR_AFTER = 86_400_000;

export class CatalogService {
  readonly #repo: CatalogRepository;
  readonly #sources: BookSource[];
  readonly #bibliography: Bibliography;
  readonly #now: () => Date;
  readonly #inFlight = new Map<string, Promise<Book | null>>();
  constructor(repo: CatalogRepository, sources: BookSource[], bibliography: Bibliography, now = () => new Date()) {
    this.#repo = repo; this.#sources = sources; this.#bibliography = bibliography; this.#now = now;
  }

  /** Local copy first; then each source in turn. A source being down only matters if none has the book. */
  async lookup(isbn13: string): Promise<Book | null> {
    const cached = this.#repo.findBook(isbn13);
    if (cached) {
      // Shown as it is; whatever was missing is there the next time the book is opened.
      const before = new Date(this.#now().getTime() - REPAIR_AFTER).toISOString();
      if (this.#repo.isIncomplete(isbn13, before)) this.#ask(isbn13).catch(() => {});
      return cached;
    }
    return this.#ask(isbn13);
  }

  /** A book page and its prices ask at the same moment; that should cost one trip to the catalog. */
  #ask(isbn13: string): Promise<Book | null> {
    const running = this.#inFlight.get(isbn13);
    if (running) return running;
    const job = this.#fetch(isbn13).finally(() => this.#inFlight.delete(isbn13));
    this.#inFlight.set(isbn13, job);
    return job;
  }

  async #fetch(isbn13: string): Promise<Book | null> {
    let failure: unknown;
    for (const source of this.#sources) {
      try {
        const book = await source.findByIsbn(isbn13);
        if (book) {
          this.#repo.saveBook(book, source.id, this.#now().toISOString());
          return this.#repo.findBook(isbn13);
        }
      } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
    return null;
  }

  async author(userId: string, key: string, refresh = false): Promise<AuthorDetail | null> {
    let author = this.#repo.author(key);
    const isLocal = key.startsWith('local-');
    if (!author) {
      const name = isLocal ? null : await this.#bibliography.authorName(key);
      if (!name) return null;
      this.#repo.saveAuthor({ key, name });
      author = this.#repo.author(key)!;
    }
    const age = author.bibliographyAt ? this.#now().getTime() - Date.parse(author.bibliographyAt) : Infinity;
    if (!isLocal && age > (refresh ? RECHECK_AFTER : BIBLIOGRAPHY_TTL)) {
      try {
        this.#repo.saveBibliography(key, await this.#bibliography.worksByAuthor(key), this.#now().toISOString());
      } catch (error) {
        // An old list is better than none.
        if (!author.bibliographyAt) throw error;
      }
    }
    return this.#repo.authorDetail(userId, key);
  }

  /** Words find titles and authors. A library number names one edition, and leads straight to it. */
  async search(userId: string, query: string): Promise<SearchResults> {
    const id = parseBookId(query);
    if (id?.kind === 'lccn' || id?.kind === 'oclc' || id?.kind === 'edition') {
      const isbn13 = await this.#bibliography.isbnFor(id.kind, id.value);
      if (isbn13) return { isbn13, authors: [], works: [] };
      // A printing from before ISBNs cannot have a book page, but its title can still be found and marked.
      const field = id.kind === 'edition' ? 'edition_key' : id.kind;
      return { isbn13: null, authors: [], works: await this.#works(userId, `${field}:${id.value}`) };
    }
    const [authors, works] = await Promise.all([this.#bibliography.searchAuthors(query), this.#works(userId, query)]);
    return { isbn13: null, authors, works };
  }

  /**
   * The printings of a title that have an ISBN, likeliest to be in hand first: English, then newest.
   * Many records leave the language out, and there a different title is the sign of a translation.
   */
  async editions(workKey: string): Promise<WorkEditions | null> {
    const found = await this.#bibliography.editions(workKey);
    if (!found) return null;
    const plain = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const original = plain(found.title);
    const foreign = (e: Edition) => (e.language === 'eng' ? 0 : e.language ? 2 : plain(e.title).startsWith(original) ? 0 : 1);
    const year = (e: Edition) => Number(e.published?.match(/\b(1[4-9]|20)\d\d\b/g)?.at(-1) ?? 0);
    const editions = found.editions.toSorted((a, b) => foreign(a) - foreign(b) || year(b) - year(a) || a.isbn13.localeCompare(b.isbn13));
    return { key: workKey, title: found.title, total: found.total, editions };
  }

  async #works(userId: string, query: string): Promise<WorkHit[]> {
    const hits = await this.#bibliography.searchWorks(query);
    const states = this.#repo.workStates(userId, hits.map((h) => h.key));
    return hits.map((hit) => ({ ...hit, ...(states.get(hit.key) ?? { state: null, itemId: null, copies: 0 }) }));
  }
}
