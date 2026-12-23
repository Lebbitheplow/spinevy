import { z } from 'zod';
import { parseCode } from '../../shared/isbn.ts';
import type { AuthorRef, Book, Edition } from '../../shared/types.ts';
import { getJson, UpstreamError, type Fetcher } from '../http.ts';
import type { DescribedWork, TasteSource } from '../recommend/ports.ts';
import type { Bibliography, BookSource, WorkRecord } from './ports.ts';

const BASE = 'https://openlibrary.org';
const SERVICE = 'Open Library';
const HEADERS = { 'User-Agent': 'Spinevy/0.1 (personal book inventory)', Accept: 'application/json' };

const named = z.object({ name: z.string() });
const dataSchema = z.object({
  title: z.string(),
  subtitle: z.string().optional(),
  authors: z.array(z.object({ name: z.string(), url: z.string().optional() })).default([]),
  publishers: z.array(named).default([]),
  publish_date: z.string().optional(),
  number_of_pages: z.number().int().optional(),
  cover: z.object({ medium: z.string().optional() }).optional(),
});
const editionSchema = z.object({
  works: z.array(z.object({ key: z.string() })).default([]),
  covers: z.array(z.number().nullable()).default([]),
  physical_format: z.string().optional(),
});
const workDoc = z.object({
  key: z.string(), title: z.string(),
  first_publish_year: z.number().int().optional(), cover_i: z.number().int().optional(),
  edition_count: z.number().int().default(0),
  author_key: z.array(z.string()).optional(), author_name: z.array(z.string()).optional(),
});
const worksSchema = z.object({ docs: z.array(workDoc) });
const describedDoc = workDoc.extend({
  subject: z.array(z.string()).default([]), ratings_average: z.number().optional(), ratings_count: z.number().default(0),
  readinglog_count: z.number().default(0),
});
const describedSchema = z.object({ docs: z.array(describedDoc) });
const DESCRIBED = 'key,title,first_publish_year,cover_i,edition_count,author_key,author_name,subject,ratings_average,ratings_count,readinglog_count';
const authorsSchema = z.object({
  docs: z.array(z.object({
    key: z.string(), name: z.string(), top_work: z.string().optional(), work_count: z.number().default(0),
  })),
});

const isbns = z.array(z.string()).default([]);
const idsSchema = z.record(z.string(), z.object({ identifiers: z.object({ isbn_13: isbns, isbn_10: isbns }).optional() }));
const BIBKEYS = { lccn: 'LCCN', oclc: 'OCLC', edition: 'OLID' } as const;
/** Popular titles run to thousands of printings; this many is plenty to find the common ones. */
const EDITIONS = 200;
const editionsSchema = z.object({ size: z.number().default(0), entries: z.array(z.unknown()).default([]) });
const printingSchema = z.object({
  title: z.string().optional(), publishers: z.array(z.string()).default([]), publish_date: z.string().optional(),
  physical_format: z.string().optional(), isbn_13: isbns, isbn_10: isbns,
  covers: z.array(z.number().nullable()).default([]), languages: z.array(z.object({ key: z.string() })).default([]),
});

const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;
const firstIsbn = (codes: string[]): string | null => {
  for (const code of codes) {
    const parsed = parseCode(code);
    if (parsed.ok) return parsed.isbn13;
  }
  return null;
};
const toWork = (d: z.infer<typeof workDoc>): WorkRecord => ({
  key: lastSegment(d.key), title: d.title, year: d.first_publish_year ?? null,
  coverId: d.cover_i ?? null, editions: d.edition_count,
});

const firstAuthor = (d: z.infer<typeof workDoc>): AuthorRef | null => {
  const key = d.author_key?.[0];
  const name = d.author_name?.[0];
  return key && name ? { key: lastSegment(key), name } : null;
};

export class OpenLibrary implements BookSource, Bibliography, TasteSource {
  readonly id = 'openlibrary';
  readonly #fetch: Fetcher;
  constructor(fetcher: Fetcher = fetch) { this.#fetch = fetcher; }

  async #get<T>(path: string, schema: z.ZodType<T>, timeoutMs = 15_000): Promise<T | null> {
    const { status, body } = await getJson(this.#fetch, SERVICE, BASE + path, { headers: HEADERS }, timeoutMs);
    if (status === 404) return null;
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new UpstreamError(`${SERVICE} sent an unexpected answer.`);
    return parsed.data;
  }

  async findByIsbn(isbn13: string): Promise<Book | null> {
    const id = `ISBN:${isbn13}`;
    const [found, edition] = await Promise.all([
      this.#get(`/api/books?bibkeys=${id}&format=json&jscmd=data`, z.record(z.string(), dataSchema)),
      // Work key and format are extras: losing them must not lose the book.
      this.#get(`/isbn/${isbn13}.json`, editionSchema).catch(() => null),
    ]);
    const data = found?.[id];
    if (!data) return null;
    // The edition record can fail on its own, so the cover is taken from whichever answer has it.
    const cover = edition?.covers.find((c): c is number => c !== null && c > 0) ?? data.cover?.medium?.match(/\/b\/id\/(\d+)-/)?.[1];
    return {
      isbn13, title: data.title, subtitle: data.subtitle ?? null,
      authors: data.authors.map((a) => {
        const key = a.url?.match(/OL\d+A/)?.[0];
        return { key: key ?? localAuthorKey(a.name), name: a.name };
      }),
      publisher: data.publishers[0]?.name ?? null, published: data.publish_date ?? null,
      pages: data.number_of_pages ?? null, format: edition?.physical_format ?? null,
      coverUrl: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
      workKey: edition?.works[0] ? lastSegment(edition.works[0].key) : null,
    };
  }

  async searchAuthors(query: string) {
    const res = await this.#get(`/search/authors.json?limit=8&q=${encodeURIComponent(query)}`, authorsSchema);
    return (res?.docs ?? []).map((a) => ({
      key: lastSegment(a.key), name: a.name, topWork: a.top_work ?? null, workCount: a.work_count,
    }));
  }

  async searchWorks(query: string) {
    const fields = 'key,title,first_publish_year,cover_i,edition_count,author_key,author_name';
    const res = await this.#get(`/search.json?limit=12&fields=${fields}&q=${encodeURIComponent(query)}`, worksSchema);
    return (res?.docs ?? []).map((d) => {
      return { ...toWork(d), author: firstAuthor(d) };
    });
  }

  describe(workKeys: string[]) { return this.#described(`key:(${workKeys.map((k) => `"/works/${k}"`).join(' OR ')})`, 'editions', workKeys.length); }
  bySubject(subject: string) { return this.#described(`subject:"${subject.replace(/["\\]/g, ' ')}" language:eng`, 'readinglog', 60); }
  byAuthor(authorKey: string) { return this.#described(`author_key:${authorKey} language:eng`, 'readinglog', 30); }
  async #described(q: string, sort: string, limit: number): Promise<DescribedWork[]> {
    const res = await this.#get(`/search.json?q=${encodeURIComponent(q)}&fields=${DESCRIBED}&sort=${sort}&limit=${limit}`, describedSchema, 30_000);
    return (res?.docs ?? []).map((d) => ({
      ...toWork(d), author: firstAuthor(d),
      // Popular books carry hundreds of subjects; the first ones are the ones that count.
      subjects: d.subject.slice(0, 80), rating: d.ratings_average ?? null, ratings: d.ratings_count, readers: d.readinglog_count,
    }));
  }

  async worksByAuthor(authorKey: string): Promise<WorkRecord[]> {
    const q = encodeURIComponent(`author_key:${authorKey} language:eng`);
    const fields = 'key,title,first_publish_year,cover_i,edition_count';
    const res = await this.#get(`/search.json?q=${q}&fields=${fields}&sort=editions&limit=400`, worksSchema);
    return (res?.docs ?? []).map(toWork);
  }

  async authorName(authorKey: string): Promise<string | null> {
    return (await this.#get(`/authors/${authorKey}.json`, named))?.name ?? null;
  }

  async isbnFor(kind: keyof typeof BIBKEYS, value: string): Promise<string | null> {
    const id = `${BIBKEYS[kind]}:${value}`;
    const found = await this.#get(`/api/books?bibkeys=${encodeURIComponent(id)}&format=json&jscmd=data`, idsSchema);
    const ids = found?.[id]?.identifiers;
    return ids ? firstIsbn([...ids.isbn_13, ...ids.isbn_10]) : null;
  }

  async editions(workKey: string): Promise<{ title: string; total: number; editions: Edition[] } | null> {
    const [work, list] = await Promise.all([
      this.#get(`/works/${workKey}.json`, z.object({ title: z.string().optional() })),
      this.#get(`/works/${workKey}/editions.json?limit=${EDITIONS}`, editionsSchema),
    ]);
    if (!work?.title || !list) return null;
    const title = work.title;
    const seen = new Set<string>();
    // Records are typed in by volunteers, so one odd entry is skipped instead of losing the whole list.
    const editions = list.entries.flatMap((entry): Edition[] => {
      const e = printingSchema.safeParse(entry).data;
      const isbn13 = e ? firstIsbn([...e.isbn_13, ...e.isbn_10]) : null;
      if (!e || !isbn13 || seen.has(isbn13)) return [];
      seen.add(isbn13);
      const cover = e.covers.find((c): c is number => c !== null && c > 0);
      return [{
        isbn13, title: e.title ?? title, publisher: e.publishers[0] ?? null, published: e.publish_date ?? null,
        format: e.physical_format ?? null, coverUrl: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
        language: e.languages[0] ? lastSegment(e.languages[0].key) : null,
      }];
    });
    return { title, total: list.size, editions };
  }
}

/** For authors Open Library does not know, so they still group and sort. */
export function localAuthorKey(name: string): string {
  return `local-${name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
}
