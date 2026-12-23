import { CONDITIONS, type Book, type User } from '../../shared/types.ts';
import type { CatalogService } from '../catalog/service.ts';
import type { InventoryRepository } from '../inventory/repository.ts';
import type { PriceSource, Quote } from '../pricing/ports.ts';
import type { PricingService } from '../pricing/service.ts';
import { summarize, type Offer } from '../pricing/stats.ts';

/** Invented prices for trying the app without keys. Only ever used by `npm run demo`. */
export class SamplePrices implements PriceSource {
  readonly id = 'sample';
  readonly label = 'Sample data';

  async quote(book: Book): Promise<Quote> {
    let seed = Number(book.isbn13.slice(-9));
    const random = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
    random();
    const base = 700 + random() * 1800;
    const offers = CONDITIONS.flatMap((condition, i): Offer[] => {
      const worth = base * [1.7, 1.25, 1, 0.8, 0.62][i]!;
      const count = 3 + Math.floor(random() * 22);
      return Array.from({ length: count }, () => ({
        condition, cents: Math.round(worth * (0.65 + random() * 0.9 + (random() > 0.95 ? 1.6 : 0))), url: null,
      }));
    });
    return { points: summarize(offers, 'ask'), total: offers.length, excluded: 0 };
  }
}

export const DEMO_USER: User = { id: 'demo', username: 'demo', role: 'member', mustChangePassword: false };

const SHELF = [
  ['9780307743657', 'have', 'very_good', 200], ['9781501142970', 'have', 'good', 350],
  ['9780307743688', 'have', 'like_new', 500], ['9781501156700', 'want', null, null],
  ['9780451169518', 'have', 'acceptable', 100], ['9780441013593', 'have', 'good', 300],
  ['9780060850524', 'want', null, null], ['9780061120084', 'sold', 'good', 150],
] as const;

export async function seedDemo(catalog: CatalogService, pricing: PricingService, inventory: InventoryRepository): Promise<void> {
  if (inventory.list({ sort: 'added', limit: 1, offset: 0 }).total) return;
  await Promise.all(SHELF.map(async ([isbn13, status, condition, paidCents]) => {
    const book = await catalog.lookup(isbn13).catch(() => null);
    if (!book) return;
    await pricing.pricesFor(DEMO_USER.id, book);
    const author = book.authors[0];
    inventory.add({
      isbn13, workKey: book.workKey, title: book.title, authorKey: author?.key ?? null, authorName: author?.name ?? '',
      coverUrl: book.coverUrl, status, condition, paidCents, soldCents: status === 'sold' ? 899 : null,
      targetCents: status === 'want' ? 1200 : null, location: status === 'have' ? 'Living room' : '', notes: '',
    });
  }));
}
