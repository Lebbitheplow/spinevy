import { useEffect } from 'react';
import { CODE_MESSAGES, parseCode } from '../shared/isbn.ts';
import { showToast } from './components/Toast.tsx';
import { IDLE_AFTER, ScanBuffer } from './scanBuffer.ts';

const TEXT_FIELD = 'input:not([type=radio], [type=checkbox], [type=file]), textarea';

/** Sets a React-controlled field the way typing would, so its state follows. */
function restore(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * USB and Bluetooth scanners act as keyboards. This catches a scan on any page and with any field
 * focused, whether the scanner ends with Enter, Tab or nothing.
 */
export function useHandheldScanner(go: (path: string) => void) {
  useEffect(() => {
    const buffer = new ScanBuffer();
    let field: HTMLInputElement | HTMLTextAreaElement | null = null;
    let before = '';
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Returns true when the burst was a barcode and has been dealt with. */
    const finish = (code: string | null): boolean => {
      if (!code) return false;
      const parsed = parseCode(code);
      if (!parsed.ok && code.length < 12) return false;
      if (field) restore(field, before);
      if (!parsed.ok) { showToast(CODE_MESSAGES[parsed.reason]); return true; }
      if (document.querySelector('.item-form')) showToast('Opened the scanned book. The form you had open was not saved.');
      go(`/book/${parsed.isbn13}`);
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) { clearTimeout(timer); buffer.reset(); return; }
      if (/^[\dXx]$/.test(e.key)) {
        clearTimeout(timer);
        if (buffer.push(e.key, e.timeStamp)) {
          field = e.target instanceof Element && e.target.matches(TEXT_FIELD) ? e.target as HTMLInputElement : null;
          before = field?.value ?? '';
        }
        timer = setTimeout(() => finish(buffer.take(performance.now(), Infinity)), IDLE_AFTER);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        clearTimeout(timer);
        if (finish(buffer.take(e.timeStamp))) { e.preventDefault(); e.stopPropagation(); }
      } else if (e.key.length === 1) { clearTimeout(timer); buffer.reset(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); };
  }, [go]);
}
