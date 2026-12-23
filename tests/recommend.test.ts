import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCache } from '../src/server/cache/apiCache.ts';
import { Pace, Rest } from '../src/server/cache/pace.ts';
import { CatalogRepository } from '../src/server/catalog/repository.ts';
import { openDatabase, type Db } from '../src/server/db/database.ts';
import { UpstreamError } from '../src/server/http.ts';
import { InventoryRepository } from '../src/server/inventory/repository.ts';
import type { DescribedWork, Pick, TasteSource } from '../src/server/recommend/ports.ts';
import { RecommendRepository } from '../src/server/recommend/repository.ts';
import { sample } from '../src/server/recommend/score.ts';
import { RecommendService } from '../src/server/recommend/service.ts';
import { cleanSubjects } from '../src/server/recommend/subjects.ts';
import type { Status } from '../src/shared/types.ts';

const HERBERT = { key: 'OL1A', name: 'Frank Herbert' };
const other = (n: number) => ({ key: `OL${n}A`, name: `Writer ${n}` });
const work = (n: number, title: string, author: { key: string; name: string }, subjects: string[], more: Partial<DescribedWork> = {}): DescribedWork => ({
  key: `OL${n}W`, title, year: 1965, coverId: null, editions: 20, author, subjects, rating: 4, ratings: 100, readers: 500, ...more,
});
const DUNE = work(1, 'Dune', HERBERT, ['Fiction', 'Science fiction', 'Ecology', 'Deserts', 'nyt:mass-market=2021']);
const SPACE = [
  work(2, 'Dune Messiah', HERBERT, ['Science fiction', 'Deserts']),
  work(3, 'Red Mars', other(3), ['Science fiction', 'Ecology', 'Mars']),
  work(4, 'Dune (Movie Tie-In)', HERBERT, ['Science fiction']),
  work(5, 'Dune Box Set', HERBERT, ['Science fiction']),
];
const ROMANCE = work(6, 'A Summer Kiss', other(6), ['Romance', 'Beaches']);

let db: Db;
let now: Date;
let source: { [K in keyof TasteSource]: ReturnType<typeof vi.fn> };
let service: RecommendService;
const own = (w: DescribedWork, status: Status = 'have') => new InventoryRepository(db, 'me', () => now).add({
  isbn13: null, workKey: w.key, title: w.title, authorKey: w.author!.key, authorName: w.author!.name, coverUrl: null,
  status, condition: null, paidCents: null, soldCents: null, targetCents: null, location: '', notes: '',
});
const titles = () => service.get('me').picks.map((p) => p.title);
const later = (minutes: number) => { now = new Date(now.getTime() + minutes * 60_000); };

beforeEach(() => {
  db = openDatabase(':memory:');
  now = new Date('2026-12-22T12:00:00Z');
  source = {
    describe: vi.fn(async (keys: string[]) => [DUNE, ROMANCE, ...SPACE].filter((w) => keys.includes(w.key))),
    bySubject: vi.fn(async () => [DUNE, ...SPACE, ROMANCE]), byAuthor: vi.fn(async () => [DUNE, SPACE[0]!]),
  };
  const clock = () => now;
  service = new RecommendService(new RecommendRepository(db), source as unknown as TasteSource, new ApiCache(db, () => now.getTime()),
    new Pace(0, new Rest()), new CatalogRepository(db), clock);
});

describe('RecommendService', () => {
  it('has nothing to say about an empty library and asks nobody', () => {
    expect(service.get('me')).toEqual({ state: 'empty', picks: [] });
    expect(source.describe).not.toHaveBeenCalled();
  });
  it('answers straight away while the first list is made, then explains each pick', async () => {
    own(DUNE);
    expect(service.get('me')).toEqual({ state: 'building', picks: [] });
    await service.build('me');
    const { state, picks } = service.get('me');
    expect(state).toBe('ready');
    expect(picks.find((p) => p.title === 'Dune Messiah')!.reasons[0]).toBe('More from Frank Herbert');
    expect(picks.find((p) => p.title === 'Red Mars')!.reasons[0]).toMatch(/^Like Dune: /);
    // Not the book itself in another edition, and not a bundle of it.
    expect(picks.map((p) => p.title)).not.toEqual(expect.arrayContaining(['Dune']));
    expect(picks.some((p) => /Tie-In|Box Set/.test(p.title))).toBe(false);
  });
  it('asks for one more title when one is added, not for the whole shelf again', async () => {
    own(DUNE);
    await service.build('me');
    const asked = source.bySubject.mock.calls.length;
    own(ROMANCE, 'want'); later(10);
    expect(service.get('me').state).toBe('ready');
    await service.build('me');
    expect(source.describe.mock.calls.map(([keys]) => keys)).toEqual([['OL1W'], ['OL6W']]);
    // Only the new subjects are looked up; the old ones are still on file.
    expect(source.bySubject.mock.calls.slice(asked).flat()).toEqual(expect.not.arrayContaining(['science fiction']));
  });
  it('keeps a title in place right after it is marked and leaves it out of the next list', async () => {
    own(DUNE);
    await service.build('me');
    own(SPACE[1]!, 'want');
    expect(service.get('me').picks.find((p) => p.title === 'Red Mars')).toMatchObject({ state: 'want', copies: 0, itemId: expect.any(String) });
    later(10); service.get('me');
    await service.build('me');
    expect(titles()).not.toContain('Red Mars');
  });
  it('learns from skipped titles', async () => {
    const candidates = [work(20, 'One', other(20), ['Science fiction', 'Robots']), work(21, 'Two', other(21), ['Science fiction', 'Aliens'])];
    source.bySubject.mockImplementation(async () => candidates); source.byAuthor.mockImplementation(async () => []);
    own(DUNE); own(work(30, 'Bad robots', other(20), ['Robots']), 'skip');
    source.describe.mockImplementation(async (keys: string[]) => [DUNE, work(30, 'Bad robots', other(20), ['Robots'])].filter((w) => keys.includes(w.key)));
    await service.build('me');
    expect(titles()).toEqual(['Two', 'One']);
  });
  it('keeps the old list when the catalog is down, and does not ask again at once', async () => {
    own(DUNE);
    await service.build('me');
    const before = titles();
    const down = async () => { throw new UpstreamError('down'); };
    source.describe.mockImplementation(down); source.bySubject.mockImplementation(down); source.byAuthor.mockImplementation(down);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    own(work(40, 'New', other(40), []), 'have'); later(10);
    expect(titles()).toEqual(before);
    await service.build('me');
    source.describe.mockClear();
    expect(titles()).toEqual(before);
    expect(source.describe).not.toHaveBeenCalled();
  });
});

describe('cleanSubjects', () => {
  it('keeps what describes a book and drops shelving notes, prizes and other languages', () => {
    expect(cleanSubjects(['Fiction', 'Fiction, science fiction, general', 'Science Fiction', 'nyt:hardcover=2011-09-04', 'Reading Level-Grade 9', 'New York Times bestseller',
      'Ficción', 'series:Red_Rising Saga', 'FICTION / Horror', 'Hugo Award Winner', 'Dune (Imaginary place)']))
      .toEqual(['science fiction', 'series:red rising saga', 'horror', 'dune (imaginary place)']);
  });
});

describe('sample', () => {
  const picks: Pick[] = Array.from({ length: 100 }, (_, i) => ({
    key: `OL${i}W`, title: `T${i}`, year: null, coverId: null, editions: 1, author: other(i % 40), score: 100 - i, reasons: ['r'],
  }));
  it('deals the same hand for the same seed and another for the next', () => {
    expect(sample(picks, 24, 'a')).toEqual(sample(picks, 24, 'a'));
    expect(sample(picks, 24, 'a')).not.toEqual(sample(picks, 24, 'b'));
  });
  it('favours the best, repeats nothing and never lets one author fill the list', () => {
    const dealt = sample(picks, 24, 'a');
    expect(new Set(dealt.map((p) => p.key)).size).toBe(24);
    expect(dealt.filter((p) => p.score > 75).length).toBeGreaterThanOrEqual(12);
    const crowded = picks.map((p, i) => ({ ...p, author: other(i < 80 ? 1 : i) }));
    expect(sample(crowded, 24, 'a').filter((p) => p.author!.key === 'OL1A')).toHaveLength(3);
  });
});
