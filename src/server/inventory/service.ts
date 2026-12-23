import type { Condition, Item, Status } from '../../shared/types.ts';
import type { ItemChanges } from './events.ts';
import type { InventoryRepository } from './repository.ts';

export interface ShelveRequest {
  isbn13: string | null; workKey: string | null; title: string;
  authorKey: string | null; authorName: string; coverUrl: string | null;
  status: Status; condition: Condition | null;
  paidCents: number | null; targetCents: number | null; location: string; notes: string;
}

export class InventoryService {
  readonly #repo: InventoryRepository;
  constructor(repo: InventoryRepository) { this.#repo = repo; }

  /**
   * Buying a book you were looking for turns the want into a copy instead of leaving both behind.
   * Owning several copies is fine; wanting or skipping the same title twice is not.
   */
  shelve(request: ShelveRequest): Item {
    const existing = this.#related(request);
    const open = existing.find((i) => i.status === 'want') ?? existing.find((i) => i.status === 'skip');
    if (open) {
      const { isbn13, workKey, targetCents, notes, ...rest } = request;
      const changes: ItemChanges = {
        ...rest, isbn13: isbn13 ?? open.isbn13, workKey: workKey ?? open.workKey,
        targetCents: targetCents ?? open.targetCents, notes: notes || open.notes,
      };
      return this.#repo.change(open.id, changes)!;
    }
    return this.#repo.add({ ...request, soldCents: null });
  }

  #related(request: ShelveRequest): Item[] {
    // An empty string matches nothing, so a missing ISBN or work never pairs unrelated items.
    return this.#repo.forBook(request.isbn13 ?? '', request.workKey);
  }
}
