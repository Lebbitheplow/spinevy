import { useEffect, useRef } from 'react';
import { calm } from '../transitions.ts';

const LENGTH = 700;

/** A figure that runs up to its value, and from the old value to the new one when it changes. Never re-renders the page to do it. */
export function Count({ value, format }: { value: number; format: (value: number) => string }) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const write = useRef(format);
  write.current = format;
  useEffect(() => {
    const el = node.current!;
    const from = shown.current;
    if (calm() || from === value) { shown.current = value; el.textContent = write.current(value); return; }
    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      const t = Math.min((now - start) / LENGTH, 1);
      shown.current = t < 1 ? Math.round(from + (value - from) * (1 - (1 - t) ** 4)) : value;
      el.textContent = write.current(shown.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  // The real figure is in the page from the start, for anything that reads it instead of watching it.
  return <><span ref={node} aria-hidden="true">{format(shown.current)}</span><span className="visually-hidden">{format(value)}</span></>;
}
