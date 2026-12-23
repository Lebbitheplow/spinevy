import { useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import { useRecommendations } from '../api.ts';
import { Cover, coverById } from '../components/Cover.tsx';
import { Icon } from '../components/Icons.tsx';
import { Loading } from '../components/Loading.tsx';
import { WorkButtons } from '../components/WorkButtons.tsx';

export default function Discover() {
  const [shuffle, setShuffle] = useState(0);
  const { data, isError, error, refetch } = useRecommendations(shuffle);
  const picks = data?.picks ?? [];
  return (
    <div className="page">
      <div className="section-head">
        <div>
          <h1>For you</h1>
          {data?.state === 'ready' && <p className="note">Chosen from what you own, want and skip. Skip a title and you will see less like it.</p>}
        </div>
        {picks.length > 0 && <button className="button outline" onClick={() => setShuffle((n) => n + 1)}><Icon name="shuffle" />Shuffle</button>}
      </div>
      {isError && <p className="problem">{error.message}</p>}
      {data?.state === 'building' && <Loading>Reading your shelves and looking for company for them. The first time takes about half a minute…</Loading>}
      {data?.state === 'empty' && <p className="empty">Suggestions grow from your library. <Link href="/">Scan a book</Link> or <Link href="/find">search for one you want</Link>, and they start here.</p>}
      {data?.state === 'unavailable' && (
        <div className="own-actions"><p className="problem">Open Library is not answering, so there are no suggestions yet. Spinevy tries again in a few minutes.</p>
          <button className="button outline" onClick={() => void refetch()}>Check now</button></div>
      )}
      {data?.state === 'ready' && !picks.length && <p className="empty">Nothing new to suggest right now. Add a few more books and look again.</p>}
      <ul className="picks" key={shuffle}>
        {picks.map((p, i) => (
          <li key={p.key} style={{ '--i': Math.min(i, 14) } as CSSProperties} className={p.state === 'skip' ? 'passed' : ''}>
            <Link href={`/title/${p.key}`} tabIndex={-1} aria-hidden="true"><Cover url={coverById(p.coverId)} title={p.title} /></Link>
            <div className="pick-text">
              <strong><Link href={`/title/${p.key}`}>{p.title}</Link></strong>
              <span>{p.author && <Link href={`/authors/${p.author.key}`}>{p.author.name}</Link>}{p.year && ` ${p.year}`}</span>
              {p.reasons.map((r) => <span className="reason" key={r}>{r}</span>)}
            </div>
            <WorkButtons work={p} author={p.author} />
          </li>
        ))}
      </ul>
    </div>
  );
}
