import type { Condition } from './types.ts';

/** When several shops sell a book in the same condition, the one with the most listings says best what is typical. */
export function mostListed<T extends { condition: Condition; count: number }>(points: T[], condition: Condition): T | undefined {
  return points.filter((p) => p.condition === condition).reduce<T | undefined>((best, p) => (best && best.count >= p.count ? best : p), undefined);
}
