/** Counts failures per key in a sliding window. In memory on purpose: a restart forgives everyone. */
export class Throttle {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => Date;
  readonly #failures = new Map<string, number[]>();
  constructor(limit: number, windowMs: number, now = () => new Date()) {
    this.#limit = limit; this.#windowMs = windowMs; this.#now = now;
  }

  blocked(key: string): boolean { return this.#recent(key).length >= this.#limit; }

  fail(key: string): void {
    if (this.#failures.size > 10_000) for (const k of this.#failures.keys()) this.#recent(k);
    this.#failures.set(key, [...this.#recent(key), this.#now().getTime()]);
  }

  /** Takes back one failure, for an attempt that was counted up front and then turned out fine. */
  forgive(key: string): void {
    const rest = this.#recent(key).slice(0, -1);
    if (rest.length) this.#failures.set(key, rest); else this.#failures.delete(key);
  }

  clear(key: string): void { this.#failures.delete(key); }

  #recent(key: string): number[] {
    const since = this.#now().getTime() - this.#windowMs;
    const recent = (this.#failures.get(key) ?? []).filter((t) => t > since);
    if (recent.length) this.#failures.set(key, recent); else this.#failures.delete(key);
    return recent;
  }
}

/**
 * Lets a few slow jobs run at once and turns the rest away once the line is long.
 * Password hashing shares four worker threads with everything else Node does off the main thread,
 * so a flood of sign-ins must not be able to take all of them.
 */
export class Gate {
  readonly #limit: number;
  readonly #line: number;
  readonly #refuse: () => Error;
  readonly #waiting: (() => void)[] = [];
  #running = 0;
  constructor(limit: number, line: number, refuse: () => Error) { this.#limit = limit; this.#line = line; this.#refuse = refuse; }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.#running >= this.#limit) {
      if (this.#waiting.length >= this.#line) throw this.#refuse();
      // The finished job hands its place straight to whoever is first in line.
      await new Promise<void>((go) => { this.#waiting.push(go); });
    } else this.#running++;
    try {
      return await work();
    } finally {
      const next = this.#waiting.shift();
      if (next) next(); else this.#running--;
    }
  }
}
