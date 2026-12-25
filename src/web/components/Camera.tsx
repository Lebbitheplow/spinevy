import { useEffect, useRef, useState } from 'react';
import { parseCode } from '../../shared/isbn.ts';
import { adjust, openSharpLens } from '../lens.ts';
import { readCode } from '../readCode.ts';

const REMEMBER = 'camera-on';
/** The lens and zoom that last read a barcode on this phone. */
const SETUP = 'camera-setup';
type Setup = { lens?: string; magnify?: boolean };
/** How long to look before magnifying, and how many failures in a row mean the reader itself is broken. */
const STUCK_AFTER = 5000;
const BROKEN_AFTER = 5;

function lastSetup(): Setup {
  try { return JSON.parse(localStorage.getItem(SETUP) ?? '{}') ?? {}; } catch { return {}; }
}
function keepSetup(setup: Setup): void {
  try { localStorage.setItem(SETUP, JSON.stringify(setup)); } catch { /* blocked: it is worked out again next time */ }
}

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
  const [setup, setSetup] = useState(lastSetup);
  const [lenses, setLenses] = useState<string[]>([]);
  const current = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    const run = async () => {
      try {
        const opened = await openSharpLens(navigator.mediaDevices, setup.lens, () => stopped);
        stream = opened.stream;
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const track = stream.getVideoTracks()[0]!;
        current.current = track.getSettings().deviceId;
        setLenses(opened.lenses);
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        let magnified = await adjust(track, opened.can, !!setup.magnify);
        let helped = magnified;
        let lastRefused = '';
        let failures = 0;
        const began = performance.now();
        while (!stopped) {
          let code: string | null = null;
          if (el.readyState >= 2) {
            try { code = await readCode(el); failures = 0; }
            catch { if (++failures === BROKEN_AFTER && !stopped) setMessage('The barcode reader could not start. Check your connection, try Chrome, or type the ISBN below.'); }
          }
          if (stopped) return;
          if (code) {
            // A store barcode beside the ISBN should not end the scan; explain it once and keep looking.
            if (parseCode(code).ok) {
              keepSetup({ lens: opened.id, magnify: magnified });
              navigator.vibrate?.(60); handler.current(code); return;
            }
            if (code !== lastRefused) { lastRefused = code; setMessage('That is a store barcode. Look for one starting 978, often inside the front cover.'); }
          } else if (!helped && !failures && !lastRefused && performance.now() - began > STUCK_AFTER) {
            // Usually the book is closer than the lens can focus. Magnifying lets it be held further away.
            helped = true;
            magnified = await adjust(track, opened.can, true);
            if (stopped) return;
            setMessage('Move the book back slowly until the lines look sharp.');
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
  }, [on, setup]);

  const start = () => { setMessage(null); sessionStorage.setItem(REMEMBER, '1'); setOn(true); };
  const stop = () => { sessionStorage.removeItem(REMEMBER); setMessage(null); setOn(false); };
  const nextLens = () => {
    setMessage(null);
    setSetup({ lens: lenses[(lenses.indexOf(current.current ?? '') + 1) % lenses.length] });
  };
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
          <div className="camera-actions">
            {lenses.length > 1 && <button className="button quiet" onClick={nextLens}>Try another lens</button>}
            <button className="button quiet" onClick={stop}>Stop camera</button>
          </div>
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
