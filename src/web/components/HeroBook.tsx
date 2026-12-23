import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Book } from '../../shared/types.ts';
import { bookStyle, clothOf, CoverFace, spineStyle } from './Cover.tsx';

const REST = 24;
const DEGREES_PER_PX = 0.55;

/**
 * The book itself, to pick up and turn over. Drag to spin it, press to open the cover.
 * Dragging only sets two numbers; the browser's own animation does the rest, off the main thread.
 */
export function HeroBook({ book }: { book: Book }) {
  const stage = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const angle = useRef(REST);
  const drag = useRef<{ x: number; y: number; from: number; moved: boolean; lastX: number; lastAt: number; speed: number } | null>(null);
  /** Letting go after a drag also counts as a click, and that one must not open the cover. */
  const dragged = useRef(false);

  const turnTo = (degrees: number, tilt = 0) => {
    angle.current = degrees;
    stage.current!.style.setProperty('--ry', `${degrees}deg`);
    stage.current!.style.setProperty('--rx', `${tilt}deg`);
  };
  /** Settles showing the front or the back, whichever is nearer. */
  const settle = (degrees: number) => turnTo(Math.round((degrees - REST) / 180) * 180 + REST);

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button) return;
    dragged.current = false;
    drag.current = { x: e.clientX, y: e.clientY, from: angle.current, moved: false, lastX: e.clientX, lastAt: e.timeStamp, speed: 0 };
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x) < 6) return;
      d.moved = true;
      setOpen(false);
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.dataset.held = '';
    }
    const elapsed = e.timeStamp - d.lastAt;
    if (elapsed > 0) d.speed = d.speed * 0.6 + ((e.clientX - d.lastX) / elapsed) * 0.4;
    d.lastX = e.clientX; d.lastAt = e.timeStamp;
    turnTo(d.from + (e.clientX - d.x) * DEGREES_PER_PX, Math.max(-24, Math.min(24, (d.y - e.clientY) * 0.25)));
  };
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    dragged.current = true;
    delete e.currentTarget.dataset.held;
    // A flick carries on turning for a moment.
    const carry = e.timeStamp - d.lastAt < 80 ? Math.max(-300, Math.min(300, d.speed * 180)) : 0;
    settle(angle.current + carry);
  };
  const click = () => {
    if (dragged.current) { dragged.current = false; return; }
    settle(Math.round((angle.current - REST) / 360) * 360 + REST);
    setOpen(!open);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setOpen(false);
    settle(angle.current + (e.key === 'ArrowLeft' ? -180 : 180));
  };
  const { title, coverUrl: url } = book;
  return (
    <button ref={stage} type="button" className={`book3d hero-book ${clothOf(title)}`} style={bookStyle(title, book.pages)} data-open={open || undefined}
      aria-label={open ? 'Close the cover' : 'Open the cover'} aria-expanded={open}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click} onKeyDown={key}>
      <span className="sway">
        <span className="turn">
          <span className="face back" style={spineStyle(url)} />
          <span className="face spine" style={spineStyle(url)}><span>{title}</span></span>
          <span className="face pages" /><span className="face page-top" /><span className="face page-foot" />
          <span className="face leaf">
            <span className="leaf-title">{title}</span>
            <span>{book.authors.map((a) => a.name).join(', ')}</span>
            <span className="leaf-foot">{[book.publisher, book.published].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="board">
            <span className="face front"><CoverFace url={url} title={title} size="L" eager /></span>
            <span className="face endpaper" />
          </span>
        </span>
      </span>
    </button>
  );
}
