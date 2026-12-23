import type { AuthorRef, Status } from '../../shared/types.ts';
import type { WorkRecord } from '../catalog/ports.ts';

/** A title with everything needed to compare it to another one. */
export interface DescribedWork extends WorkRecord {
  author: AuthorRef | null; subjects: string[];
  rating: number | null; ratings: number;
  /** How many people keep it on a reading list. */
  readers: number;
}

export interface TasteSource {
  /** Titles by their keys, in no particular order. Unknown ones are left out. */
  describe(workKeys: string[]): Promise<DescribedWork[]>;
  bySubject(subject: string): Promise<DescribedWork[]>;
  byAuthor(authorKey: string): Promise<DescribedWork[]>;
}

/** Something in the person's library, newest first. */
export interface Shelved { workKey: string; title: string; authorKey: string | null; status: Status }

export interface Pick { key: string; title: string; year: number | null; coverId: number | null; editions: number; author: AuthorRef | null; score: number; reasons: string[] }
