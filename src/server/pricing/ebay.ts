import { z } from 'zod';
import type { Book, Condition } from '../../shared/types.ts';
import { getJson, UpstreamError, type Fetcher } from '../http.ts';
import type { PriceSource, Quote } from './ports.ts';
import { summarize, type Offer } from './stats.ts';

/** eBay's condition IDs for the Books category. */
const CONDITION_IDS: Record<string, Condition> = {
  1000: 'new', 2750: 'like_new', 4000: 'very_good', 5000: 'good', 6000: 'acceptable',
};
const PAGE = 200;
const MAX_PAGES = 3;

const money = z.object({ value: z.string(), currency: z.string() });
const searchSchema = z.object({
  total: z.number().default(0),
  itemSummaries: z.array(z.object({
    title: z.string(), conditionId: z.string().optional(), price: money.optional(),
    itemWebUrl: z.string().optional(),
    shippingOptions: z.array(z.object({ shippingCost: money.optional() })).default([]),
  })).default([]),
});
type Listing = z.infer<typeof searchSchema>['itemSummaries'][number];
const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() });

export interface EbayOptions { clientId: string; clientSecret: string; zip: string }

/** Live fixed-price listings, priced as the buyer pays them: item plus shipping. */
export class EbaySource implements PriceSource {
  readonly id = 'ebay';
  readonly label = 'eBay';
  readonly #options: EbayOptions;
  readonly #fetch: Fetcher;
  #token: { value: string; expires: number } | null = null;
  constructor(options: EbayOptions, fetcher: Fetcher = fetch) { this.#options = options; this.#fetch = fetcher; }

  async quote(book: Book): Promise<Quote> {
    let found = await this.#search({ gtin: book.isbn13 });
    // Many sellers type the ISBN into the title instead of the product field.
    if (!found.listings.length) found = await this.#search({ q: book.isbn13 });
    const offers = found.listings.flatMap((l) => toOffer(l, book.title));
    return { points: summarize(offers, 'ask'), total: found.total, excluded: found.listings.length - offers.length };
  }

  async #search(by: Record<string, string>): Promise<{ total: number; listings: Listing[] }> {
    const page = async (index: number) => {
      const params = new URLSearchParams({
        ...by, limit: String(PAGE), offset: String(index * PAGE),
        filter: 'buyingOptions:{FIXED_PRICE},priceCurrency:USD,deliveryCountry:US',
      });
      const res = await this.#request(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params}`);
      if (res.status >= 400) throw new UpstreamError(`eBay refused the search (${res.status}).`);
      const parsed = searchSchema.safeParse(res.body);
      if (!parsed.success) throw new UpstreamError('eBay sent an unexpected answer.');
      return parsed.data;
    };
    const first = await page(0);
    const pages = Math.min(Math.ceil(first.total / PAGE), MAX_PAGES);
    const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 1)));
    return { total: first.total, listings: [first, ...rest].flatMap((p) => p.itemSummaries) };
  }

  async #request(url: string, retry = true): Promise<{ status: number; body: unknown }> {
    const location = `country=US${this.#options.zip ? `,zip=${this.#options.zip}` : ''}`;
    const res = await getJson(this.#fetch, 'eBay', url, {
      headers: {
        Authorization: `Bearer ${await this.#accessToken()}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
        'X-EBAY-C-ENDUSERCTX': `contextualLocation=${encodeURIComponent(location)}`,
      },
    });
    if (res.status === 401 && retry) { this.#token = null; return this.#request(url, false); }
    return res;
  }

  async #accessToken(): Promise<string> {
    if (this.#token && this.#token.expires > Date.now()) return this.#token.value;
    const { clientId, clientSecret } = this.#options;
    const { body } = await getJson(this.#fetch, 'eBay', 'https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
    });
    const token = tokenSchema.safeParse(body);
    if (!token.success) throw new UpstreamError('eBay did not accept the API keys. Check them in the settings file.');
    this.#token = { value: token.data.access_token, expires: Date.now() + (token.data.expires_in - 60) * 1000 };
    return this.#token.value;
  }
}

/** Leaves out anything that would distort the figures: lots, signed copies, no condition, no shipping quote. */
function toOffer(listing: Listing, bookTitle: string): Offer[] {
  const condition = CONDITION_IDS[listing.conditionId ?? ''];
  const shipping = listing.shippingOptions.find((s) => s.shippingCost?.currency === 'USD')?.shippingCost;
  if (!condition || !shipping || listing.price?.currency !== 'USD') return [];
  const distorts = /\b(lot|bundle|set of \d+|signed|autographed)\b/i;
  if (distorts.test(listing.title) && !distorts.test(bookTitle)) return [];
  const cents = Math.round((Number(listing.price.value) + Number(shipping.value)) * 100);
  if (!Number.isFinite(cents) || cents <= 0) return [];
  return [{ condition, cents, url: listing.itemWebUrl ?? null }];
}
