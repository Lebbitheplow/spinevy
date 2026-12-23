/** Scanners send keys a few milliseconds apart; nobody types thirteen digits this quickly. */
export const MAX_KEY_GAP = 80;
/** How long to wait for more keys from a scanner that sends no Enter or Tab at the end. */
export const IDLE_AFTER = 150;
const SHORTEST = 9;

/** Separates a HID scanner's burst of keys from ordinary typing. */
export class ScanBuffer {
  #typed = '';
  #last = -Infinity;

  /** Returns true when this key starts a new burst. */
  push(key: string, at: number): boolean {
    const starts = at - this.#last > MAX_KEY_GAP || !this.#typed;
    this.#typed = starts ? key : this.#typed + key;
    this.#last = at;
    return starts;
  }

  /** Hands over a finished burst, or null if it was too short or too slow to be a scan. */
  take(at: number, maxGap = MAX_KEY_GAP): string | null {
    const code = at - this.#last <= maxGap && this.#typed.length >= SHORTEST ? this.#typed : null;
    this.reset();
    return code;
  }

  reset(): void { this.#typed = ''; this.#last = -Infinity; }
}
