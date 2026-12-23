import { isIP } from 'node:net';
import { dirname, join } from 'node:path';

export interface Config {
  host: string; port: number; dbPath: string; demo: boolean;
  /** Downloaded cover pictures. Safe to delete: they are fetched again when needed, so backups leave them out. */
  coverDir: string;
  /** Set when a reverse proxy sits in front: the address people type, and the proxy's own IP so its headers can be believed. */
  publicUrl: string | null; trustedProxy: string | null;
  ebay: { clientId: string; clientSecret: string; zip: string } | null;
  booksrunKey: string | null; googleBooksKey: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const text = (name: string): string => env[name]?.trim() ?? '';
  const port = Number(text('PORT') || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT is not valid: ${env.PORT}`);
  const zip = text('EBAY_SHIP_TO_ZIP');
  if (zip && !/^\d{5}$/.test(zip)) throw new Error('EBAY_SHIP_TO_ZIP must be five digits');
  const publicUrl = text('PUBLIC_URL');
  if (publicUrl && !/^https?:\/\/[^/]+\/?$/.test(publicUrl)) throw new Error('PUBLIC_URL must look like https://books.example.com');
  if (text('TRUSTED_PROXY') && !isIP(text('TRUSTED_PROXY'))) throw new Error('TRUSTED_PROXY must be an IP address');
  const dbPath = text('DB_PATH') || 'data/spinevy.db';
  return {
    host: text('HOST') || '127.0.0.1',
    port,
    dbPath,
    coverDir: text('COVER_DIR') || join(dirname(dbPath), 'covers'),
    demo: text('DEMO') === '1',
    publicUrl: publicUrl.replace(/\/$/, '') || null,
    trustedProxy: text('TRUSTED_PROXY') || null,
    ebay: text('EBAY_CLIENT_ID') && text('EBAY_CLIENT_SECRET')
      ? { clientId: text('EBAY_CLIENT_ID'), clientSecret: text('EBAY_CLIENT_SECRET'), zip }
      : null,
    booksrunKey: text('BOOKSRUN_API_KEY') || null,
    googleBooksKey: text('GOOGLE_BOOKS_API_KEY') || null,
  };
}
