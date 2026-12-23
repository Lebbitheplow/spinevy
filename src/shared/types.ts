export const CONDITIONS = ['new', 'like_new', 'very_good', 'good', 'acceptable'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABELS: Record<Condition, string> = {
  new: 'New', like_new: 'Like new', very_good: 'Very good', good: 'Good', acceptable: 'Acceptable',
};

/** have = on the shelf, want = looking for it, sold = gone, skip = not interested */
export const STATUSES = ['have', 'want', 'sold', 'skip'] as const;
export type Status = (typeof STATUSES)[number];

/** ask = what sellers list it for, sold = a completed sale, buyback = cash a dealer will pay you */
export type PriceKind = 'ask' | 'sold' | 'buyback';

export interface AuthorRef { key: string; name: string }

export interface Book {
  isbn13: string; title: string; subtitle: string | null; authors: AuthorRef[];
  publisher: string | null; published: string | null; pages: number | null;
  format: string | null; coverUrl: string | null; workKey: string | null;
}

/** All money is integer cents (USD). */
export interface PricePoint {
  condition: Condition; kind: PriceKind;
  low: number; median: number; high: number; p25: number; p75: number;
  count: number; url: string | null;
}

export interface PriceReport {
  source: string; label: string; fetchedAt: string; points: PricePoint[];
  /** Listings found by the source, and how many were left out of the figures. */
  total: number; excluded: number;
}

export interface ManualPrice {
  id: number; condition: Condition; kind: 'ask' | 'sold'; cents: number; place: string; seenAt: string;
}

export interface PriceHistoryPoint { day: string; condition: Condition; median: number }

export interface BookPrices {
  reports: PriceReport[]; manual: ManualPrice[]; history: PriceHistoryPoint[];
  errors: { source: string; label: string; message: string }[];
}

export interface Item {
  id: string; isbn13: string | null; workKey: string | null; title: string;
  authorKey: string | null; authorName: string; coverUrl: string | null;
  status: Status; condition: Condition | null;
  paidCents: number | null; soldCents: number | null; targetCents: number | null;
  location: string; notes: string; addedAt: string; updatedAt: string;
  /** Typical asking price for this copy's condition, and the cheapest in any condition. */
  valueCents: number | null; lowestCents: number | null;
  /** From the catalog, so a book can be drawn as thick as it is. */
  pages: number | null;
}

export interface LibraryStats {
  have: number; want: number; sold: number; valueCents: number; pricedCount: number;
  paidCents: number; soldCents: number;
}

export interface AuthorSummary {
  key: string; name: string; have: number; want: number; followed: boolean;
}

export interface AuthorWork {
  key: string; title: string; year: number | null; coverId: number | null;
  editions: number; state: Status | null; itemId: string | null; copies: number;
}

export interface AuthorDetail { key: string; name: string; followed: boolean; works: AuthorWork[] }

export interface WorkHit {
  key: string; title: string; year: number | null; coverId: number | null; author: AuthorRef | null;
  editions: number; state: Status | null; itemId: string | null; copies: number;
}
/** Something to look for, and what in the library it was chosen from. */
export interface Suggestion extends WorkHit { reasons: string[] }
/** empty: nothing on the shelf to go by yet. unavailable: the catalog could not be reached; it is tried again shortly. */
export interface Recommendations { state: 'ready' | 'building' | 'empty' | 'unavailable'; picks: Suggestion[] }
export interface AuthorHit extends AuthorRef { topWork: string | null; workCount: number }
/** isbn13 is set when what was typed names exactly one book, so there is nothing to choose between. */
export interface SearchResults { isbn13: string | null; authors: AuthorHit[]; works: WorkHit[] }

/** One printing of a title. Only printings with an ISBN are listed, since that is what a book page is keyed by. */
export interface Edition {
  isbn13: string; title: string; publisher: string | null; published: string | null;
  format: string | null; coverUrl: string | null; language: string | null;
}
/** total counts every printing on file, with or without an ISBN. */
export interface WorkEditions { key: string; title: string; total: number; editions: Edition[] }

export interface SourceStatus { id: string; label: string; connected: boolean; gives: string }
export interface AppStatus { demo: boolean; sources: SourceStatus[] }

export interface Lookup { book: Book; items: Item[] }

/** mustChangePassword: the admin chose the current password, so the person has to replace it before doing anything else. */
export interface User { id: string; username: string; role: 'admin' | 'member'; mustChangePassword: boolean }
/** invited: the account is waiting for the person to open their link and choose a password. */
export interface Person extends User { disabled: boolean; invited: boolean; books: number; canDelete: boolean; createdAt: string }
/** setup = create the admin account, reset = choose a password for an account that exists: an invitation, or a forgotten password */
export type LinkKind = 'setup' | 'reset';
