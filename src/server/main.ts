import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import { Hono, type Context } from 'hono';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttps } from 'node:https';
import { networkInterfaces } from 'node:os';
import { visitorAddress } from './accounts/address.ts';
import { compose } from './compose.ts';
import { loadConfig } from './config.ts';
import { DEMO_USER, seedDemo } from './demo/demo.ts';
import { InventoryRepository } from './inventory/repository.ts';

const config = loadConfig(process.env);
const clientAddress = (c: Context): string =>
  visitorAddress(getConnInfo(c).remote.address ?? 'unknown', (name) => c.req.header(name), config.trustedProxy);
const { app: api, db, accounts, catalog, pricing, recommend } = compose(config, clientAddress, fetch, (line) => console.log(`[accounts] ${line}`));

const app = new Hono();
app.use(compress());
app.route('/', api);
app.use('/assets/*', async (c, next) => {
  await next();
  if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
});
// The page and the service worker are checked on every visit, so a new release is picked up at once. Icons may wait a day.
app.use('*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', /\.(png|svg)$/.test(c.req.path) ? 'public, max-age=86400' : 'no-cache');
});
// Proxies like to keep anything ending in .js for a day, and a stale service worker holds back every update. This address has no ending.
app.get('/service-worker', serveStatic({ path: './dist/sw.js', precompressed: true }));
// The build leaves a compressed copy beside each file, so nothing is compressed again for every visitor.
app.use('*', serveStatic({ root: './dist', precompressed: true }));
// A file from an older release is gone, not a page: answering with the app would be kept as that file for a year.
app.get('/assets/*', (c) => c.notFound());
app.get('*', serveStatic({ path: './dist/index.html', precompressed: true }));

const lan = config.host !== '127.0.0.1' && config.host !== 'localhost';
const secure = lan && existsSync('config/certs/cert.pem');
const server = serve({
  fetch: app.fetch, port: config.port, hostname: config.host,
  ...(secure ? {
    createServer: createHttps,
    serverOptions: { cert: readFileSync('config/certs/cert.pem'), key: readFileSync('config/certs/key.pem') },
  } : {}),
}, () => {
  const scheme = secure ? 'https' : 'http';
  console.log(`Spinevy: ${scheme}://localhost:${config.port}${config.demo ? '  (demo, sample prices)' : ''}`);
  if (lan && !config.publicUrl) {
    for (const n of Object.values(networkInterfaces()).flat()) {
      if (n?.family === 'IPv4' && !n.internal) console.log(`On your phone: ${scheme}://${n.address}:${config.port}`);
    }
    if (!secure) console.log('Passwords cross your network unencrypted, and live camera scanning needs HTTPS. Run "npm run cert" once, then start again.');
  }
  if (lan && config.demo) console.log('The demo has no sign-in: anyone who can reach this address can use it.');
  if (config.trustedProxy && !config.publicUrl?.startsWith('https:')) {
    console.log('TRUSTED_PROXY is set without an https PUBLIC_URL, so sign-in cookies are not locked to HTTPS. Set PUBLIC_URL to the address people type.');
  }
  const setup = config.demo ? null : accounts.setupLink();
  if (setup) {
    const address = config.publicUrl ?? `${scheme}://localhost:${config.port}`;
    console.log(`\nNo accounts yet. Open this to create yours (the admin account):\n${address}/join#${setup}\n`);
  }
  if (!existsSync('dist/index.html')) console.log('The interface is not built yet. Run "npm run build".');
});

if (config.demo) seedDemo(catalog, pricing, new InventoryRepository(db, DEMO_USER.id)).catch((e) => console.error('Demo data failed to load:', e));

// Suggestions are refreshed while nobody is waiting for them: soon after a start, then a few times a day.
const warm = () => { recommend.warm().catch((e) => console.error('[recommend]', e)); };
setTimeout(warm, 60_000).unref();
setInterval(warm, 6 * 3_600_000).unref();

const stop = () => { server.close(); db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
