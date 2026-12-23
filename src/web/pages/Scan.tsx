import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { CODE_MESSAGES, parseCode } from '../../shared/isbn.ts';
import type { Item } from '../../shared/types.ts';
import { api, useRecommendations, useStats } from '../api.ts';
import { Bookcase } from '../components/Bookcase.tsx';
import { Camera } from '../components/Camera.tsx';
import { Cat } from '../components/Cat.tsx';
import { coverById } from '../components/Cover.tsx';
import { SearchBox } from '../components/SearchBox.tsx';
import { plural, roundMoney } from '../format.ts';

const STATE = { have: null, want: 'Want', sold: 'Sold', skip: 'Skipped' } as const;

export function Scan() {
  const [, go] = useLocation();
  const [error, setError] = useState<string | null>(null);
  const stats = useStats();
  const recent = useQuery({
    queryKey: ['library', 'recent'], queryFn: () => api<{ items: Item[] }>('/items?sort=added&limit=12'),
  });
  const forYou = useRecommendations();
  const picks = forYou.data?.picks.filter((p) => p.state === null).slice(0, 12) ?? [];

  /** What the camera read. Typing goes through the search box instead. */
  const open = (code: string) => {
    const parsed = parseCode(code);
    if (parsed.ok) go(`/book/${parsed.isbn13}`);
    else setError(CODE_MESSAGES[parsed.reason]);
  };

  return (
    <div className="scan">
      <section className="scan-stage">
        <div className="motes" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
        <h1>What is this book worth?</h1>
        <Camera onCode={open} />
        <SearchBox button="primary" problem={error} onEdit={() => setError(null)} />
      </section>
      <div className="ledge" aria-hidden="true"><Cat /></div>
      <section className="recent">
        <div className="section-head">
          <h2>Recently added</h2>
          {!!stats.data?.have && (
            <Link href="/library">
              {plural(stats.data.have, 'book')}{stats.data.pricedCount > 0 && `, about ${roundMoney(stats.data.valueCents)}`}
            </Link>
          )}
        </div>
        {recent.data?.items.length ? (
          <Bookcase layout="row" volumes={recent.data.items.map((i) => ({
            key: i.id, title: i.title, coverUrl: i.coverUrl, pages: i.pages, status: i.status,
            href: i.isbn13 ? `/book/${i.isbn13}` : /^OL\d+W$/.test(i.workKey ?? '') ? `/title/${i.workKey}` : `/library?status=${i.status}`,
            label: STATE[i.status] && <span className={`state state-${i.status}`}>{STATE[i.status]}</span>,
          }))} />
        ) : (
          recent.isSuccess && <p className="empty">Scan a book and choose “I have it” or “I want it”. It will show up here.</p>
        )}
        {recent.isError && <p className="problem">{recent.error.message}</p>}
      </section>
      {picks.length > 0 && (
        <section className="recent">
          <div className="section-head"><h2>You might like</h2><Link href="/discover">See why, and more</Link></div>
          <Bookcase layout="row" volumes={picks.map((p) => ({
            key: p.key, title: p.title, coverUrl: coverById(p.coverId), href: `/title/${p.key}`, label: <span className="shelf-by">{p.author?.name}</span>,
          }))} />
        </section>
      )}
    </div>
  );
}
