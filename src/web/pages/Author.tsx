import { useQuery, useQueryClient } from '@tanstack/react-query';
import { memo, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import type { AuthorDetail, AuthorRef, AuthorWork } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Cover, coverById } from '../components/Cover.tsx';
import { Loading } from '../components/Loading.tsx';
import { showToast } from '../components/Toast.tsx';
import { WorkButtons } from '../components/WorkButtons.tsx';
import { hash } from '../format.ts';

type Filter = 'all' | 'have' | 'want' | 'missing';
const isMissing = (w: AuthorWork) => w.state === null || w.state === 'sold';
const matches = (w: AuthorWork, f: Filter) => f === 'all' || (f === 'missing' ? isMissing(w) : w.state === f);

/** Open Library lists every pamphlet and foreign anthology; the books people collect have many editions. */
function mainWorks(works: AuthorWork[]): AuthorWork[] {
  const main = works.filter((w) => w.editions >= 5 || w.state !== null);
  return main.length >= 8 ? main : works;
}

export default function Author({ id }: { id: string }) {
  const client = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [everything, setEverything] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const author = useQuery({ queryKey: ['library', 'author', id], queryFn: () => api<AuthorDetail>(`/authors/${id}`) });
  const works = useMemo(() => {
    const all = author.data?.works ?? [];
    return everything ? all : mainWorks(all).filter((w) => w.state !== 'skip');
  }, [author.data, everything]);
  const name = author.data?.name ?? '';
  const ref = useMemo(() => ({ key: id, name }), [id, name]);

  if (author.isPending) return <div className="page"><Loading>Building the shelf…</Loading></div>;
  if (author.isError) return <p className="problem page">{author.error.message}</p>;
  const { followed } = author.data;
  const count = (f: Filter) => works.filter((w) => matches(w, f)).length;
  const shown = works.filter((w) => matches(w, filter));
  const hidden = author.data.works.length - works.length;
  const follow = async () => {
    try {
      await api(`/authors/${id}/follow`, 'POST', { followed: !followed });
      await client.invalidateQueries({ queryKey: ['library'] });
    } catch (error) { showToast(error instanceof Error ? error.message : 'That did not work.'); }
  };
  const pick = (w: AuthorWork) => {
    setPicked(w.key);
    setFilter('all');
    requestAnimationFrame(() => document.getElementById(w.key)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  return (
    <div className="page author">
      <div className="section-head">
        <div><h1>{name}</h1><p className="tally">You have <strong>{count('have')}</strong> of {works.length}</p></div>
        <button className="button outline" aria-pressed={followed} onClick={() => void follow()}>{followed ? 'Following' : 'Follow'}</button>
      </div>
      <div className={`shelf ${unfolded ? '' : 'folded'}`}>
        {works.map((w, i) => {
          const h = hash(w.key);
          return (
            <span className="slot" key={w.key} style={{ '--i': Math.min(i, 60) } as CSSProperties}><button className={`spine spine-${w.state ?? 'missing'} cloth-${h % 8}`} title={`${w.title}${w.year ? ` (${w.year})` : ''}`}
              style={{ height: 108 + ((h >>> 4) % 34), width: 24 + ((h >>> 10) % 12) }} onClick={() => pick(w)}>
              <span>{w.title}</span>
            </button></span>
          );
        })}
      </div>
      {works.length > 24 && <button className="button quiet unfold" onClick={() => setUnfolded(!unfolded)}>{unfolded ? 'Fold the shelves away' : 'Show every shelf'}</button>}
      <p className="legend"><i className="key key-have" /> Have <i className="key key-want" /> Want <i className="key key-missing" /> Missing</p>
      <div className="tabs" role="group" aria-label="Show">
        {(['all', 'have', 'want', 'missing'] as const).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{{ all: 'All', have: 'Have', want: 'Want', missing: 'Missing' }[f]} {count(f)}</button>
        ))}
      </div>
      {!shown.length && <p className="empty">Nothing in this group.</p>}
      <ul className="works">
        {shown.map((w) => (
          <WorkRow key={w.key} work={w} author={ref} picked={picked === w.key} />
        ))}
      </ul>
      {(hidden > 0 || everything) && (
        <button className="button outline more" onClick={() => setEverything(!everything)}>
          {everything ? 'Show main titles only' : `Show ${hidden} lesser-known and skipped titles`}
        </button>
      )}
    </div>
  );
}

/** Remembered between draws: marking one title should not redraw the other four hundred. */
const WorkRow = memo(function WorkRow({ work: w, author, picked }: { work: AuthorWork; author: AuthorRef; picked: boolean }) {
  const href = /^\d{13}$/.test(w.key) ? `/book/${w.key}` : /^OL\d+W$/.test(w.key) ? `/title/${w.key}` : null;
  return (
    <li id={w.key} className={picked ? 'picked' : ''}>
      <Cover url={coverById(w.coverId)} title={w.title} />
      <div className="work-text">
        <strong>{href ? <Link href={href}>{w.title}</Link> : w.title}</strong>
        <span className="muted">{[w.year, w.state === 'sold' && 'sold', w.state === 'skip' && 'skipped'].filter(Boolean).join(', ')}</span>
      </div>
      <WorkButtons work={w} author={author} />
    </li>
  );
}, (a, b) => a.picked === b.picked && a.author === b.author && a.work.key === b.work.key && a.work.state === b.work.state
  && a.work.itemId === b.work.itemId && a.work.copies === b.work.copies && a.work.coverId === b.work.coverId);
