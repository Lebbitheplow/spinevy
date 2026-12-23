import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Fetcher } from '../http.ts';

export type CoverSize = 'M' | 'L';
/** missing: there is no such picture. unavailable: nobody answered, so it is worth asking again later. */
export type CoverResult = { kind: 'found'; image: Uint8Array<ArrayBuffer> } | { kind: 'missing' } | { kind: 'unavailable' };

export interface CoverOptions {
  dir: string; fetcher?: Fetcher; now?: () => number;
  /** How long the first host gets before the second is asked as well, and how long either gets in all. */
  hedgeMs?: number; timeoutMs?: number; maxBytes?: number;
}

const MAX_IMAGE = 4 * 1024 * 1024;
const MISSING_FOR = 86_400_000;
const AVOID_FOR = 5 * 60_000;
const AT_ONCE = 8;
const LINE = 400;

/** Open Library hands covers from here on over to archive.org, filed by number. */
const ARCHIVED_FROM = 8_000_000;
const primary = (id: number, size: CoverSize) => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`;
function archive(id: number, size: CoverSize): string | null {
  if (id < ARCHIVED_FROM) return null;
  const name = String(id).padStart(10, '0');
  const item = `${size.toLowerCase()}_covers_${name.slice(0, 4)}`;
  return `https://archive.org/download/${item}/${item}_${name.slice(4, 6)}.zip/${name}-${size}.jpg`;
}

const isJpegOrPng = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50);

/**
 * Keeps every cover on disk after its first download. Open Library's cover host is often slow and sometimes
 * accepts a connection without ever answering, so nobody should wait on it twice, or for long even once.
 * Only cover numbers are accepted, never addresses, so this cannot be pointed at anything else.
 */
export class CoverService {
  readonly #dir: string;
  readonly #fetch: Fetcher;
  readonly #now: () => number;
  readonly #hedgeMs: number;
  readonly #timeoutMs: number;
  readonly #maxBytes: number;
  readonly #inFlight = new Map<string, Promise<CoverResult>>();
  readonly #missing = new Map<string, number>();
  readonly #waiting: (() => void)[] = [];
  #running = 0;
  #avoidPrimaryUntil = 0;
  /** Bytes on disk; unknown until the folder has been measured once. */
  #used: number | null = null;

  constructor({ dir, fetcher = fetch, now = Date.now, hedgeMs = 1200, timeoutMs = 12_000, maxBytes = 512 * 1024 * 1024 }: CoverOptions) {
    this.#dir = dir; this.#fetch = fetcher; this.#now = now;
    this.#hedgeMs = hedgeMs; this.#timeoutMs = timeoutMs; this.#maxBytes = maxBytes;
  }

  async get(id: number, size: CoverSize): Promise<CoverResult> {
    const name = `${id}-${size}`;
    const kept = await readFile(join(this.#dir, name)).catch(() => null);
    if (kept) return { kind: 'found', image: new Uint8Array(kept) };
    if ((this.#missing.get(name) ?? 0) > this.#now()) return { kind: 'missing' };
    const running = this.#inFlight.get(name);
    if (running) return running;
    const job = this.#download(id, size, name).finally(() => this.#inFlight.delete(name));
    this.#inFlight.set(name, job);
    return job;
  }

  /** Fetches ahead of time, so a book's cover is already here when its page asks for it. */
  warm(url: string | null): void {
    const id = /^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d{1,10})-[SML]\.jpg$/.exec(url ?? '')?.[1];
    if (id) void Promise.all([this.get(Number(id), 'M'), this.get(Number(id), 'L')]).catch(() => {});
  }

  async #download(id: number, size: CoverSize, name: string): Promise<CoverResult> {
    if (this.#waiting.length >= LINE) return { kind: 'unavailable' };
    if (this.#running >= AT_ONCE) await new Promise<void>((go) => { this.#waiting.push(go); });
    else this.#running++;
    try {
      const result = await this.#race(id, size);
      if (result.kind === 'missing') {
        if (this.#missing.size > 5000) this.#missing.clear();
        this.#missing.set(name, this.#now() + MISSING_FOR);
      }
      // A full or read-only disk must not cost anyone their picture.
      if (result.kind === 'found') await this.#keep(name, result.image).catch((e) => console.error('[covers]', e));
      return result;
    } finally {
      const next = this.#waiting.shift();
      if (next) next(); else this.#running--;
    }
  }

  /** Asks one host, then the other too if the first is slow. Whichever has the picture first wins. */
  async #race(id: number, size: CoverSize): Promise<CoverResult> {
    const second = archive(id, size);
    const done = new AbortController();
    const askPrimary = async (): Promise<CoverResult> => {
      const result = await this.#ask(primary(id, size), done.signal);
      if (result.kind === 'unavailable' && !done.signal.aborted) this.#avoidPrimaryUntil = this.#now() + AVOID_FOR;
      return result;
    };
    if (!second) return askPrimary();
    const askSecond = () => this.#ask(second, done.signal);
    const order = this.#avoidPrimaryUntil > this.#now() ? [askSecond, askPrimary] : [askPrimary, askSecond];
    try {
      const first = order[0]!();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<null>((resolve) => { timer = setTimeout(resolve, this.#hedgeMs, null); });
      const early = await Promise.race([first, slow]);
      clearTimeout(timer);
      if (early?.kind === 'found') return early;
      const other = order[1]!();
      const results = [first, other];
      const winner = await Promise.any(results.map(async (r) => {
        const result = await r;
        if (result.kind !== 'found') throw new Error(result.kind);
        return result;
      })).catch(() => null);
      if (winner) {
        // The first host was still silent when the second had already delivered: ask the second first for a while.
        if (early === null && order[0] === askPrimary && winner === await Promise.race([other, null])) this.#avoidPrimaryUntil = this.#now() + AVOID_FOR;
        return winner;
      }
      // Only the host that owns the numbering can say a picture does not exist.
      const verdict = await results[order.indexOf(askPrimary)]!;
      return verdict.kind === 'missing' ? verdict : { kind: 'unavailable' };
    } finally { done.abort(); }
  }

  async #ask(url: string, done: AbortSignal): Promise<CoverResult> {
    try {
      const res = await this.#fetch(url, { signal: AbortSignal.any([done, AbortSignal.timeout(this.#timeoutMs)]) });
      if (res.status === 404) { await res.body?.cancel(); return { kind: 'missing' }; }
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE) { await res.body?.cancel(); return { kind: 'unavailable' }; }
      const image = new Uint8Array(await res.arrayBuffer());
      return image.length <= MAX_IMAGE && isJpegOrPng(image) ? { kind: 'found', image } : { kind: 'missing' };
    } catch { return { kind: 'unavailable' }; }
  }

  /** Written beside its final name first, so a half-finished file is never served. */
  async #keep(name: string, image: Uint8Array): Promise<void> {
    await mkdir(this.#dir, { recursive: true, mode: 0o700 });
    const file = join(this.#dir, name);
    await writeFile(`${file}.part`, image, { mode: 0o600 });
    await rename(`${file}.part`, file);
    this.#used = this.#used === null ? await this.#measure() : this.#used + image.length;
    if (this.#used > this.#maxBytes) this.#used = await this.#prune();
  }

  async #files(): Promise<{ file: string; size: number; at: number }[]> {
    const names = await readdir(this.#dir);
    const files = await Promise.all(names.map(async (n) => {
      const file = join(this.#dir, n);
      const s = await stat(file).catch(() => null);
      return s && { file, size: s.size, at: s.mtimeMs };
    }));
    return files.filter((f) => f !== null);
  }

  async #measure(): Promise<number> { return (await this.#files()).reduce((sum, f) => sum + f.size, 0); }

  /** Drops the oldest covers until a fifth of the space is free again. They come back when next looked at. */
  async #prune(): Promise<number> {
    const files = (await this.#files()).sort((a, b) => a.at - b.at);
    let used = files.reduce((sum, f) => sum + f.size, 0);
    for (const f of files) {
      if (used <= this.#maxBytes * 0.8) break;
      await rm(f.file, { force: true });
      used -= f.size;
    }
    return used;
  }
}
