import { CONDITIONS, type Condition, type PriceKind, type PricePoint } from '../../shared/types.ts';

export interface Offer { condition: Condition; cents: number; url: string | null }

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const a = sorted[lo]!;
  const b = sorted[Math.ceil(at)]!;
  return Math.round(a + (b - a) * (at - lo));
}

export function summarize(offers: Offer[], kind: PriceKind): PricePoint[] {
  return CONDITIONS.flatMap((condition) => {
    const group = offers.filter((o) => o.condition === condition).sort((a, b) => a.cents - b.cents);
    if (!group.length) return [];
    const cents = group.map((o) => o.cents);
    return [{
      condition, kind, low: cents[0]!, p25: quantile(cents, 0.25), median: quantile(cents, 0.5),
      p75: quantile(cents, 0.75), high: cents.at(-1)!, count: cents.length, url: group[0]!.url,
    }];
  });
}
