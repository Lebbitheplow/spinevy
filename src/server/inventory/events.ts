import type { Item } from '../../shared/types.ts';

/** The part of an item that is recorded; values come from pricing at read time. */
export type ItemState = Omit<Item, 'valueCents' | 'lowestCents' | 'pages' | 'updatedAt'>;
export type ItemChanges = Partial<Pick<ItemState,
  'status' | 'condition' | 'paidCents' | 'soldCents' | 'targetCents' | 'location' | 'notes'
  | 'isbn13' | 'workKey' | 'title' | 'authorKey' | 'authorName' | 'coverUrl'>>;

export type ItemEvent =
  | { type: 'ItemAdded'; data: ItemState }
  | { type: 'ItemChanged'; data: ItemChanges }
  | { type: 'ItemRemoved'; data: Record<string, never> }
  | { type: 'ItemRestored'; data: Record<string, never> };

export interface Replayed { state: ItemState; removed: boolean }

export function replay(events: ItemEvent[]): Replayed | null {
  const [first, ...rest] = events;
  if (!first) return null;
  if (first.type !== 'ItemAdded') throw new Error(`${first.type} came before ItemAdded`);
  let state: ItemState = first.data;
  let removed = false;
  for (const event of rest) {
    if (event.type === 'ItemChanged') state = { ...state, ...event.data };
    else if (event.type !== 'ItemAdded') removed = event.type === 'ItemRemoved';
  }
  return { state, removed };
}
