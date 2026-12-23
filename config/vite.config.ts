import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('../src/web', import.meta.url));
const outDir = fileURLToPath(new URL('../dist', import.meta.url));

/** Compresses once, at the highest setting, instead of on every request. Fonts and pictures are compressed already. */
const precompress = (): Plugin => ({
  name: 'precompress', apply: 'build',
  closeBundle() {
    for (const name of readdirSync(outDir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.(html|js|css|wasm|svg|webmanifest)$/.test(name)) continue;
      const file = join(outDir, name);
      const data = readFileSync(file);
      writeFileSync(`${file}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }));
      writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
    }
  },
});

/** Asks for the fonts every page needs along with the page itself, instead of after the styles have been read. */
const preloadFonts = (): Plugin => ({
  name: 'preload-fonts', apply: 'build',
  transformIndexHtml: { order: 'post', handler: (_, { bundle }) => Object.keys(bundle ?? {})
    .filter((f) => /(sofia-sans-latin-wght|young-serif-latin-400)-normal.*\.woff2$/.test(f))
    .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: true }, injectTo: 'head' as const })) },
});

/** Writes the service worker with the list of files the app needs to open without a connection. Fonts for other alphabets and the big scanner are kept once used. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker', apply: 'build',
  generateBundle: { order: 'post', handler(_, bundle) {
    const files = ['/', '/theme.js', '/logo.svg', '/favicon.svg', '/app.webmanifest', '/icon-192.png', ...Object.keys(bundle)
      .filter((f) => f.startsWith('assets/') && (/\.(js|css)$/.test(f) || /-latin-(wght|400)-normal.*\.woff2$/.test(f))).map((f) => `/${f}`)];
    const template = readFileSync(join(root, 'sw.js'), 'utf8');
    const release = createHash('sha256').update(template).update(files.join());
    for (const name of ['index.html', 'public/theme.js', 'public/logo.svg', 'public/favicon.svg', 'public/app.webmanifest', 'public/icon-192.png']) release.update(readFileSync(join(root, name)));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: template.replace('__RELEASE__', release.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)) });
  } },
});

export default defineConfig({
  root,
  plugins: [react(), preloadFonts(), serviceWorker(), precompress()],
  build: { outDir, emptyOutDir: true, assetsInlineLimit: 0, cssTarget: ['chrome123', 'safari17.5', 'firefox128'] },
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
});
