import { parseCode } from '../shared/isbn.ts';

export type Detector = { detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type BuiltIn = { new(options: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

const FORMATS = ['ean_13', 'upc_a'];
const STRIKES = 3;

/** The phone's own reader, which copes with soft and tilted barcodes far better than the bundled one. */
async function loadBuiltIn(): Promise<Detector | null> {
  const Reader = (globalThis as { BarcodeDetector?: BuiltIn }).BarcodeDetector;
  if (!Reader) return null;
  const formats = await Reader.getSupportedFormats();
  return formats.includes('ean_13') ? new Reader({ formats: FORMATS.filter((f) => formats.includes(f)) }) : null;
}

/** The bundled reader is about 1 MB, so it loads only when someone scans. */
async function loadBundled(): Promise<Detector> {
  const [{ BarcodeDetector, prepareZXingModule }, wasm] = await Promise.all([
    import('barcode-detector/ponyfill'), import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasm.default : prefix + path) },
  });
  return new BarcodeDetector({ formats: ['ean_13', 'upc_a'] });
}

const within = <T>(work: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(no, ms, new Error('Too slow')); })])
    .finally(() => clearTimeout(timer));
};

/**
 * Tries the phone's reader first and the bundled one after it. Throws when neither works, so that a broken
 * reader is never mistaken for a picture without a barcode.
 */
export function makeReader(builtIn: () => Promise<Detector | null>, bundled: () => Promise<Detector>, patience = 3000) {
  let own: Promise<Detector | null> | null = null;
  let packed: Promise<Detector> | null = null;
  let packedReady = false;
  let strikes = 0;

  const loadPacked = () => {
    packed ??= bundled().then((d) => { packedReady = true; return d; });
    packed.catch(() => { packed = null; });
    return packed;
  };

  /** Prefers an ISBN when several barcodes are in view, as on most back covers. */
  return async (source: ImageBitmapSource): Promise<string | null> => {
    const seen: string[] = [];
    const isbn = () => seen.find((c) => parseCode(c).ok);
    let worked = false;
    own ??= builtIn().catch(() => null);
    const loading = loadPacked();

    const phone = strikes < STRIKES ? await own : null;
    if (phone) {
      try {
        seen.push(...(await within(phone.detect(source), patience)).map((c) => c.rawValue));
        worked = true;
        strikes = 0;
      } catch { strikes++; }
    }
    // While the bundled reader is still downloading, a working phone reader carries on without it.
    if (!isbn() && (packedReady || !worked)) {
      try { seen.push(...(await (await loading).detect(source)).map((c) => c.rawValue)); }
      catch (error) { if (!worked) throw error; }
    }
    return isbn() ?? seen[0] ?? null;
  };
}

export const readCode = makeReader(loadBuiltIn, loadBundled);
