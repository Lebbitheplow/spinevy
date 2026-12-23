import type { Book, PricePoint } from '../../shared/types.ts';

export interface Quote { points: PricePoint[]; total: number; excluded: number }

export interface PriceSource {
  readonly id: string;
  readonly label: string;
  quote(book: Book): Promise<Quote>;
}
