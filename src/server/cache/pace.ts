import { UpstreamError } from '../http.ts';

/** Remembers which services said "too many requests" and leaves them alone for a while. */
export class Rest {
  readonly #until = new Map<string, number>();
  readonly #forMs: number;
  readonly #now: () => number;
  constructor(forMs = 15 * 60_000, now: () => number = Date.now) { this.#forMs = forMs; this.#now = now; }
  resting(service: string): boolean { return (this.#until.get(service) ?? 0) > this.#now(); }
  /** Call with whatever went wrong; only a rate limit counts. */
  note(service: string, error: unknown): void {
    if (error instanceof UpstreamError && error.status === 429) this.#until.set(service, this.#now() + this.#forMs);
  }
}

/** Runs background requests one at a time with a pause between, so catching up never looks like an attack. */
export class Pace {
  readonly #gapMs: number;
  readonly #rest: Rest;
  #tail: Promise<unknown> = Promise.resolve();
  constructor(gapMs = 400, rest = new Rest()) { this.#gapMs = gapMs; this.#rest = rest; }

  run<T>(work: () => Promise<T>): Promise<T> {
    const job = this.#tail.then(async () => {
      if (this.#rest.resting('')) throw new UpstreamError('Waiting out a rate limit.', 429);
      try { return await work(); } catch (error) { this.#rest.note('', error); throw error; }
    });
    this.#tail = job.catch(() => {}).then(() => new Promise((done) => setTimeout(done, this.#gapMs)));
    return job;
  }
}
