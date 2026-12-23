import type { Book } from '../src/shared/types.ts';

export const BOOK: Book = {
  isbn13: '9780307743657', title: 'The Shining', subtitle: null, authors: [{ key: 'OL19981A', name: 'Stephen King' }],
  publisher: 'Anchor Books', published: '2012', pages: 688, format: 'Paperback', coverUrl: null, workKey: 'OL81633W',
};

export const json = (body: unknown, status = 200): Response => Response.json(body, { status });

export const listing = (conditionId: string, price: string, shipping: string | null, title = 'The Shining by Stephen King') => ({
  title, conditionId, price: { value: price, currency: 'USD' }, itemWebUrl: 'https://www.ebay.com/itm/1',
  shippingOptions: shipping === null ? [{}] : [{ shippingCost: { value: shipping, currency: 'USD' } }],
});
