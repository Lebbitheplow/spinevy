import type { Recommendations, Status } from '../../shared/types.ts';
import { CATALOG, type ApiCache } from '../cache/apiCache.ts';
import type { Pace } from '../cache/pace.ts';
import type { DescribedWork, Shelved, TasteSource } from './ports.ts';
import type { RecommendRepository } from './repository.ts';
import { buildProfile, plainTitle, rank, rarity, sample, topAuthors, topSubjects, weightOf } from './score.ts';

const FRESH_FOR = 7 * 86_400_000;
/** Marking twenty books in a row should lead to one new list, not twenty. */
const SETTLE = 5 * 60_000;
const RETRY_AFTER = 5 * 60_000;
const SEEDS = 80;
const BATCH = 40;
const SUBJECTS = 8;
const AUTHORS = 6;
const POOL = 180;
const SHOWN = 24;

interface States { workStates(userId: string, keys: string[]): Map<string, { state: Status; itemId: string; copies: number }> }

/**
 * Suggests titles from what is already on the shelf. Lists are built in the background and stored, so opening
 * the page never waits on a catalog, and everything asked of the catalog is kept and shared between people.
 */
export class RecommendService {
  readonly #repo: RecommendRepository;
  readonly #source: TasteSource;
  readonly #cache: ApiCache;
  readonly #pace: Pace;
  readonly #states: States;
  readonly #now: () => Date;
  readonly #building = new Map<string, Promise<void>>();
  readonly #failedAt = new Map<string, number>();
  constructor(repo: RecommendRepository, source: TasteSource, cache: ApiCache, pace: Pace, states: States, now = () => new Date()) {
    this.#repo = repo; this.#source = source; this.#cache = cache; this.#pace = pace; this.#states = states; this.#now = now;
  }

  get(userId: string, shuffle = 0): Recommendations {
    const library = this.#repo.library(userId);
    if (!library.some((b) => b.status !== 'skip')) return { state: 'empty', picks: [] };
    const saved = this.#repo.load(userId);
    if (this.#isDue(userId, saved)) void this.build(userId);
    if (!saved?.picks.length) {
      if (this.#building.has(userId)) return { state: 'building', picks: [] };
      return { state: saved ? 'ready' : 'unavailable', picks: [] };
    }
    // A title marked just now stays put with its mark showing, so the list does not jump under someone's thumb;
    // the next list leaves it out. One shelved some other way, as another edition, has no mark to show and goes at once.
    const titles = new Set(library.map((b) => plainTitle(b.title)));
    const day = this.#now().toISOString().slice(0, 10);
    const dealt = sample(saved.picks, SHOWN, `${userId} ${day} ${shuffle}`);
    const states = this.#states.workStates(userId, dealt.map((p) => p.key));
    const picks = dealt.map(({ score: _, ...p }) => ({ ...p, ...(states.get(p.key) ?? { state: null, itemId: null, copies: 0 }) }))
      .filter((p) => p.state !== null || !titles.has(plainTitle(p.title)));
    return { state: 'ready', picks };
  }

  #isDue(userId: string, saved: { stamp: string; builtAt: number } | null): boolean {
    const now = this.#now().getTime();
    if (this.#building.has(userId) || now - (this.#failedAt.get(userId) ?? -Infinity) < RETRY_AFTER) return false;
    if (!saved) return true;
    const age = now - saved.builtAt;
    return age > FRESH_FOR || (age > SETTLE && saved.stamp !== this.#repo.stamp(userId));
  }

  build(userId: string): Promise<void> {
    const running = this.#building.get(userId);
    if (running) return running;
    const job = this.#build(userId)
      .then(() => { this.#failedAt.delete(userId); }, (error) => {
        this.#failedAt.set(userId, this.#now().getTime());
        console.error('[recommend]', error instanceof Error ? error.message : error);
      })
      .finally(() => { this.#building.delete(userId); });
    this.#building.set(userId, job);
    return job;
  }

  /** Keeps lists ready for people who use the app, so theirs is waiting when they arrive. One at a time. */
  async warm(): Promise<void> {
    for (const userId of this.#repo.active(this.#now().toISOString())) {
      if (this.#isDue(userId, this.#repo.load(userId))) await this.build(userId);
    }
  }

  async #build(userId: string): Promise<void> {
    const stamp = this.#repo.stamp(userId);
    const library = this.#repo.library(userId);
    const seeds = library.map((book, i) => ({ book, w: book.status === 'skip' ? 0.5 : weightOf(book, i) }))
      .sort((a, b) => b.w - a.w).slice(0, SEEDS).map(({ book }) => book);
    const described = await this.#describe(seeds);
    // One subject or author failing must not cost the others.
    const asks = [
      ...topSubjects(library, described, SUBJECTS).map((s) => () => this.#cache.get(`subject:${s}`, () => this.#pace.run(() => this.#source.bySubject(s)))),
      ...topAuthors(library, AUTHORS).map((a) => () => this.#cache.get(`by:${a}`, () => this.#pace.run(() => this.#source.byAuthor(a)))),
    ];
    const answers = await Promise.allSettled(asks.map((ask) => ask()));
    const candidates = new Map<string, DescribedWork>();
    for (const a of answers) if (a.status === 'fulfilled') for (const work of a.value) candidates.set(work.key, work);
    const failure = answers.find((a) => a.status === 'rejected');
    if (!candidates.size && failure) throw failure.reason;
    const rare = rarity([...candidates.values(), ...described.values()]);
    const picks = rank(candidates.values(), library, buildProfile(library, described, rare), rare, POOL);
    this.#repo.save(userId, { picks, stamp, builtAt: this.#now().getTime() });
  }

  /** Kept title by title, so one new book on the shelf costs one small question and not a fresh round for all of them. */
  async #describe(books: Shelved[]): Promise<Map<string, DescribedWork>> {
    const described = new Map<string, DescribedWork>();
    const missing: string[] = [];
    for (const { workKey } of books) {
      const kept = this.#cache.peek<DescribedWork | null>(`about:${workKey}`, CATALOG.keepMs);
      if (!kept) missing.push(workKey); else if (kept.value) described.set(workKey, kept.value);
    }
    for (let i = 0; i < missing.length; i += BATCH) {
      const keys = missing.slice(i, i + BATCH);
      const found = new Map((await this.#pace.run(() => this.#source.describe(keys))).map((w) => [w.key, w]));
      for (const key of keys) {
        const work = found.get(key) ?? null;
        this.#cache.put(`about:${key}`, work);
        if (work) described.set(key, work);
      }
    }
    return described;
  }
}
