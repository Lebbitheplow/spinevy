import { cleanSubjects, isGenre } from './subjects.ts';
import type { DescribedWork, Pick, Shelved } from './ports.ts';

/** Each signal has a budget, and the strongest personal ones explain the pick. */
const POINTS = { series: 30, author: 28, similar: 40, subject: 5, subjects: 25, era: 6 } as const;
const STATUS_WEIGHT = { have: 1, want: 1.2, sold: 0.7, skip: 0 } as const;

interface Seed { title: string; authorKey: string | null; wanted: boolean; weight: number; tags: Map<string, number>; norm: number }
export interface Profile {
  authors: Map<string, number>; subjects: Map<string, number>; eras: Map<number, number>; seeds: Seed[];
  dislikedAuthors: Map<string, number>; dislikedSubjects: Map<string, number>;
}
type Described = Map<string, DescribedWork>;

const bump = <K>(map: Map<K, number>, key: K, by: number) => map.set(key, (map.get(key) ?? 0) + by);
function normalize<K>(map: Map<K, number>): Map<K, number> {
  const max = Math.max(1e-9, ...map.values());
  return new Map([...map].map(([k, v]) => [k, v / max]));
}
/** What was added lately says more about today's taste. */
const recency = (index: number) => (index < 30 ? 1.8 : index < 100 ? 1.3 : 1);
export const weightOf = (book: Shelved, index: number) => STATUS_WEIGHT[book.status] * recency(index);
const decade = (year: number) => Math.floor(year / 10) * 10;
const readable = (subject: string) => subject.replace(/ \((?!imaginary).*\)$/, '').replace(/^series:/, '');

/** The subjects worth searching for: weighted by the books that carry them, with well-known genres first in line. */
export function topSubjects(library: Shelved[], described: Described, count: number): string[] {
  const weights = new Map<string, number>();
  library.forEach((book, i) => {
    for (const s of cleanSubjects(described.get(book.workKey)?.subjects ?? [])) bump(weights, s, weightOf(book, i) * (isGenre(s) ? 2 : 1));
  });
  return [...weights].filter(([s, w]) => w > 0 && !s.startsWith('series:')).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, count).map(([s]) => s);
}

export function topAuthors(library: Shelved[], count: number): string[] {
  const weights = new Map<string, number>();
  library.forEach((book, i) => { if (book.authorKey && /^OL\d+A$/.test(book.authorKey)) bump(weights, book.authorKey, weightOf(book, i)); });
  return [...weights].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, count).map(([key]) => key);
}

/** How telling a subject is. One that half the books share separates nothing; a rare one is a real likeness. */
export function rarity(works: Iterable<DescribedWork>): (subject: string) => number {
  const seen = new Map<string, number>();
  let total = 0;
  for (const work of works) { total++; for (const s of cleanSubjects(work.subjects)) bump(seen, s, 1); }
  return (s) => Math.log(1 + total / (seen.get(s) ?? 1));
}

const tagged = (subjects: string[], rare: (s: string) => number) => {
  const tags = new Map(cleanSubjects(subjects).map((s) => [s, rare(s)]));
  return { tags, norm: Math.sqrt([...tags.values()].reduce((sum, v) => sum + v * v, 0)) || 1 };
};

export function buildProfile(library: Shelved[], described: Described, rare: (s: string) => number): Profile {
  const authors = new Map<string, number>(), subjects = new Map<string, number>(), eras = new Map<number, number>();
  const dislikedAuthors = new Map<string, number>(), dislikedSubjects = new Map<string, number>();
  const seeds: Seed[] = [];
  library.forEach((book, i) => {
    const work = described.get(book.workKey);
    const { tags, norm } = tagged(work?.subjects ?? [], rare);
    if (book.status === 'skip') {
      if (book.authorKey) bump(dislikedAuthors, book.authorKey, 1);
      for (const s of tags.keys()) bump(dislikedSubjects, s, 1);
      return;
    }
    const weight = weightOf(book, i);
    if (book.authorKey) bump(authors, book.authorKey, weight);
    for (const s of tags.keys()) bump(subjects, s, weight);
    if (work?.year) bump(eras, decade(work.year), weight);
    if (tags.size) seeds.push({ title: book.title, authorKey: book.authorKey, wanted: book.status === 'want', weight: weight / (1.2 * 1.8), tags, norm });
  });
  return {
    authors: normalize(authors), subjects: normalize(subjects), eras: normalize(eras), seeds,
    dislikedAuthors: normalize(dislikedAuthors), dislikedSubjects: normalize(dislikedSubjects),
  };
}

export function scoreWork(work: DescribedWork, profile: Profile, rare: (s: string) => number): Pick {
  const { tags, norm } = tagged(work.subjects, rare);
  const signals: { points: number; reason: string | null; rank: number }[] = [];
  const add = (points: number, rank: number, reason: string | null) => { if (points > 0) signals.push({ points, rank, reason: points > 3 ? reason : null }); };

  const series = [...tags.keys()].find((s) => s.startsWith('series:') && profile.subjects.has(s));
  if (series) add(POINTS.series, 0, `Part of ${readable(series).replace(/\b[a-z]/g, (c) => c.toUpperCase())}`);

  const authorWeight = work.author ? profile.authors.get(work.author.key) ?? 0 : 0;
  add(authorWeight * POINTS.author, 1, `More from ${work.author?.name}`);

  // The one book in the library this is most like, and what the two have in common.
  let best: { seed: Seed; likeness: number } | null = null;
  for (const seed of profile.seeds) {
    if (seed.authorKey && seed.authorKey === work.author?.key) continue;
    let dot = 0;
    for (const [s, v] of tags) { const other = seed.tags.get(s); if (other) dot += v * other; }
    const likeness = (dot / (norm * seed.norm)) * (0.6 + 0.4 * seed.weight);
    if (likeness > (best?.likeness ?? 0)) best = { seed, likeness };
  }
  if (best) {
    const { seed } = best;
    const shared = [...tags].filter(([s]) => seed.tags.has(s) && !s.startsWith('series:')).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s]) => readable(s));
    const why = shared.length ? `: ${shared.join(', ')}` : '';
    add(Math.min(best.likeness * 90, POINTS.similar), 2, `${seed.wanted ? 'Because you want' : 'Like'} ${seed.title}${why}`);
  }

  let subjectPoints = 0;
  let favourite: string | null = null;
  for (const s of tags.keys()) {
    const w = profile.subjects.get(s) ?? 0;
    if (w <= 0.1 || s.startsWith('series:')) continue;
    subjectPoints += w * POINTS.subject;
    if (isGenre(s) && w > (profile.subjects.get(favourite ?? '') ?? 0)) favourite = s;
  }
  add(Math.min(subjectPoints, POINTS.subjects), 3, favourite && `Fits your ${favourite} shelf`);
  if (work.year) add((profile.eras.get(decade(work.year)) ?? 0) * POINTS.era, 9, null);

  // Few ratings are pulled towards the average, so one five-star vote does not win.
  const rating = work.rating === null ? 0 : (work.rating * work.ratings + 3.7 * 20) / (work.ratings + 20);
  add(rating >= 4.2 ? 6 : rating >= 4 ? 3 : 0, 5, `Readers give it ${rating.toFixed(1)} out of 5`);
  add(Math.min(Math.log10(1 + work.readers) * 2.5, 9), 9, null);

  let penalty = work.author ? (profile.dislikedAuthors.get(work.author.key) ?? 0) * 12 : 0;
  for (const s of tags.keys()) penalty += Math.max(0, (profile.dislikedSubjects.get(s) ?? 0) - (profile.subjects.get(s) ?? 0)) * 2;

  const { key, title, year, coverId, editions, author } = work;
  return {
    key, title, year, coverId, editions, author,
    score: signals.reduce((sum, s) => sum + s.points, 0) - Math.min(penalty, 20),
    reasons: signals.sort((a, b) => a.rank - b.rank || b.points - a.points).flatMap((s) => s.reason ?? []).slice(0, 2),
  };
}

export const plainTitle = (title: string) => title.toLowerCase().replace(/^(the|a|an) /, '').replace(/[:(].*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** Bundles and study notes, not books to hunt for. */
const NOT_A_BOOK = /\b(box(ed)? set|omnibus|collection set|best ?sellers|condensed books|set of \d+|\d+ books|study guide|sparknotes|cliffsnotes|summary|companion|coloring book|calendar|sampler)\b| \/ /i;

/** Leaves out what the person already has an opinion on, in any edition, and keeps the best of the rest. */
export function rank(candidates: Iterable<DescribedWork>, library: Shelved[], profile: Profile, rare: (s: string) => number, limit: number): Pick[] {
  const known = new Set(library.map((b) => b.workKey));
  const titles = new Set(library.map((b) => plainTitle(b.title)));
  const seen = new Set<string>();
  const picks: Pick[] = [];
  for (const work of candidates) {
    const plain = plainTitle(work.title);
    if (known.has(work.key) || titles.has(plain) || !plain || seen.has(plain) || !work.author || work.editions < 2 || NOT_A_BOOK.test(work.title)) continue;
    seen.add(plain);
    const pick = scoreWork(work, profile, rare);
    if (pick.reasons.length) picks.push(pick);
  }
  return picks.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)).slice(0, limit);
}

/** The same seed always deals the same hand, so the list holds still until someone shuffles it or the day turns. */
function dealer(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mostly the best, with room for a surprise: six in ten from the top quarter, three from the middle, one from the rest. */
export function sample(picks: Pick[], count: number, seed: string, perAuthor = 3): Pick[] {
  const random = dealer(seed);
  const shuffled = (list: Pick[]) => list.map((p) => ({ p, at: random() })).sort((a, b) => a.at - b.at).map(({ p }) => p);
  const [a, b] = [Math.ceil(picks.length * 0.25), Math.ceil(picks.length * 0.6)];
  const tiers = [picks.slice(0, a), picks.slice(a, b), picks.slice(b)].map(shuffled);
  const quota = [Math.round(count * 0.6), Math.round(count * 0.3), count];
  const byAuthor = new Map<string, number>();
  const dealt: Pick[] = [];
  const take = (tier: Pick[], room: number) => {
    for (const p of tier) {
      if (room <= 0 || dealt.length >= count) return;
      const author = p.author?.key ?? '';
      if (dealt.includes(p) || (byAuthor.get(author) ?? 0) >= perAuthor) continue;
      bump(byAuthor, author, 1); dealt.push(p); room--;
    }
  };
  tiers.forEach((tier, i) => take(tier, quota[i]!));
  // A short tier leaves gaps; fill them from the top down.
  take(picks, count);
  return dealt.sort((x, y) => y.score - x.score);
}
