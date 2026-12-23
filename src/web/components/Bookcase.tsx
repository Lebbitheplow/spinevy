import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'wouter';
import type { Status } from '../../shared/types.ts';
import { Cover } from './Cover.tsx';

export interface Volume {
  key: string; title: string; coverUrl: string | null; pages?: number | null; status?: Status | null;
  /** Where pressing it leads; without one, onOpen is called instead. */
  href: string | null; onOpen?: () => void; label?: ReactNode;
}

/** Books standing on a wooden shelf. A row is one shelf that slides sideways; a wall is as many as it takes. */
export function Bookcase({ volumes, layout }: { volumes: Volume[]; layout: 'row' | 'wall' }) {
  return (
    <ul className={`bookcase bookcase-${layout}`}>
      {volumes.map((v, i) => {
        const inside = (
          <>
            <span className="standing">
              <Cover url={v.coverUrl} title={v.title} pages={v.pages}>{v.status === 'want' && <span className="ribbon" />}</Cover>
            </span>
            <span className="shelf-label"><span className="shelf-title">{v.title}</span>{v.label}</span>
          </>
        );
        return (
          <li key={v.key} style={{ '--i': Math.min(i, 14) } as CSSProperties}>
            {v.href ? <Link href={v.href} className="volume">{inside}</Link> : <button className="volume" onClick={v.onOpen}>{inside}</button>}
          </li>
        );
      })}
    </ul>
  );
}
