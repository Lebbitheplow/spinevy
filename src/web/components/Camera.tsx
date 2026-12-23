import { useEffect, useRef, useState } from 'react';
import { parseCode } from '../../shared/isbn.ts';

type Detector = { detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]> };
let detectorPromise: Promise<Detector> | null = null;

/** The decoder is about 1 MB, so it loads only when someone scans. */
function loadDetector(): Promise<Detector> {
  detectorPromise ??= Promise.all([
    import('barcode-detector/ponyfill'), import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]).then(([{ BarcodeDetector, prepareZXingModule }, wasm]) => {
    prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasm.default : prefix + path) },
    });
    return new BarcodeDetector({ formats: ['ean_13', 'upc_a'] });
  });
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}

/** Prefers an ISBN when several barcodes are in view, as on most back covers. */
async function readCode(source: ImageBitmapSource): Promise<string | null> {
  const codes = (await (await loadDetector()).detect(source)).map((c) => c.rawValue);
  return codes.find((c) => parseCode(c).ok) ?? codes[0] ?? null;
}

const REMEMBER = 'camera-on';
export const liveCameraAvailable = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

function cameraError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError') return 'Camera access is blocked. Allow it for this site in your browser settings.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found on this device.';
  return 'The camera could not start. Close other apps using it and try again.';
}

export function Camera({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  handler.current = onCode;
  const [on, setOn] = useState(() => liveCameraAvailable() && sessionStorage.getItem(REMEMBER) === '1');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    const run = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        await loadDetector();
        let lastRefused = '';
        while (!stopped) {
          const code = el.readyState >= 2 ? await readCode(el).catch(() => null) : null;
          if (stopped) return;
          if (code) {
            // A store barcode beside the ISBN should not end the scan; explain it once and keep looking.
            if (parseCode(code).ok) { navigator.vibrate?.(60); handler.current(code); return; }
            if (code !== lastRefused) { lastRefused = code; setMessage('That is a store barcode. Look for one starting 978, often inside the front cover.'); }
          }
          await new Promise((r) => setTimeout(r, 90));
        }
      } catch (error) {
        if (stopped) return;
        sessionStorage.removeItem(REMEMBER);
        setMessage(cameraError(error));
        setOn(false);
      }
    };
    void run();
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]);

  const start = () => { setMessage(null); sessionStorage.setItem(REMEMBER, '1'); setOn(true); };
  const stop = () => { sessionStorage.removeItem(REMEMBER); setMessage(null); setOn(false); };
  const readPhoto = async (file: File | undefined) => {
    if (!file) return;
    setMessage('Reading the photo…');
    const code = await createImageBitmap(file).then(readCode).catch(() => null);
    if (code) { setMessage(null); handler.current(code); }
    else setMessage('No barcode found in that photo. Fill the frame with the barcode and hold still.');
  };

  return (
    <div className={`camera ${on ? 'camera-on' : ''}`}>
      {on ? (
        <>
          <video ref={video} muted playsInline aria-label="Camera view" />
          <div className="sight" aria-hidden="true" />
          <button className="button quiet camera-stop" onClick={stop}>Stop camera</button>
        </>
      ) : (
        <div className="camera-idle">
          {liveCameraAvailable() && <button className="button sticker" onClick={start}>Scan with camera</button>}
          <label className={`button ${liveCameraAvailable() ? 'outline' : 'sticker'}`}>
            {liveCameraAvailable() ? 'Use a photo' : 'Take a photo of the barcode'}
            <input type="file" accept="image/*" capture="environment" className="visually-hidden"
              onChange={(e) => { void readPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
      )}
      <p className="camera-message" role="status">{message}</p>
    </div>
  );
}
