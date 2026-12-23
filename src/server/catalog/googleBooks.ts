import { z } from 'zod';
import type { Book } from '../../shared/types.ts';
import { getJson, UpstreamError, type Fetcher } from '../http.ts';
import { localAuthorKey } from './openLibrary.ts';
import type { BookSource } from './ports.ts';

const schema = z.object({
  items: z.array(z.object({
    volumeInfo: z.object({
      title: z.string(), subtitle: z.string().optional(), authors: z.array(z.string()).default([]),
      publisher: z.string().optional(), publishedDate: z.string().optional(),
      pageCount: z.number().int().optional(),
      imageLinks: z.object({ thumbnail: z.string().optional() }).optional(),
    }),
  })).default([]),
});

/** Second opinion for ISBNs Open Library is missing. Needs a free key. */
export class GoogleBooks implements BookSource {
  readonly id = 'googlebooks';
  readonly #key: string;
  readonly #fetch: Fetcher;
  constructor(key: string, fetcher: Fetcher = fetch) { this.#key = key; this.#fetch = fetcher; }

  async findByIsbn(isbn13: string): Promise<Book | null> {
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}&key=${encodeURIComponent(this.#key)}`;
    const { status, body } = await getJson(this.#fetch, 'Google Books', url);
    if (status >= 400) throw new UpstreamError('Google Books refused the request. Check the API key.');
    const info = schema.safeParse(body).data?.items[0]?.volumeInfo;
    if (!info) return null;
    return {
      isbn13, title: info.title, subtitle: info.subtitle ?? null,
      authors: info.authors.map((name) => ({ key: localAuthorKey(name), name })),
      publisher: info.publisher ?? null, published: info.publishedDate ?? null, pages: info.pageCount ?? null,
      format: null, coverUrl: info.imageLinks?.thumbnail?.replace(/^http:/, 'https:') ?? null, workKey: null,
    };
  }
}
