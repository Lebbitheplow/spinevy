import type { AuthorHit, AuthorRef, Book, Edition } from '../../shared/types.ts';

export interface WorkRecord {
  key: string; title: string; year: number | null; coverId: number | null; editions: number;
}

export interface BookSource {
  readonly id: string;
  findByIsbn(isbn13: string): Promise<Book | null>;
}

export interface Bibliography {
  searchAuthors(query: string): Promise<AuthorHit[]>;
  searchWorks(query: string): Promise<(WorkRecord & { author: AuthorRef | null })[]>;
  worksByAuthor(authorKey: string): Promise<WorkRecord[]>;
  authorName(authorKey: string): Promise<string | null>;
  /** The ISBN of the one edition a library number names, when it has one. */
  isbnFor(kind: 'lccn' | 'oclc' | 'edition', value: string): Promise<string | null>;
  /** The printings of a title, in no particular order. */
  editions(workKey: string): Promise<{ title: string; total: number; editions: Edition[] } | null>;
}
