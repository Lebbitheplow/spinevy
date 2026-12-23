import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import type { Item, SearchResults } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Cover, coverById } from '../components/Cover.tsx';
import { Loading } from '../components/Loading.tsx';
import { SearchBox } from '../components/SearchBox.tsx';
import { WorkButtons } from '../components/WorkButtons.tsx';
import { plural } from '../format.ts';

const MINE = 6;
const STATE = { have: 'On your shelf', want: 'On your want list', sold: 'Sold', skip: 'Skipped' } as const;

export default function Find() {
  const q = (new URLSearchParams(useSearch()).get('q') ?? '').trim();
  const [, go] = useLocation();
  const asked = q.length >= 2;
  const results = useQuery({
    queryKey: ['library', 'find', q], enabled: asked, staleTime: 300_000,
    queryFn: () => api<SearchResults>(`/search?q=${encodeURIComponent(q)}`),
  });
  const mine = useQuery({
    queryKey: ['library', 'items', 'any', q], enabled: asked,
    queryFn: () => api<{ items: Item[]; total: number }>(`/items?${new URLSearchParams({ q, sort: 'title', limit: String(MINE) })}`),
  });
  // A library number names one book, so there is nothing to pick from: go to it.
  const exact = results.data?.isbn13;
  useEffect(() => { if (exact) go(`/book/${exact}`, { replace: true }); }, [exact, go]);

  const owned = mine.data?.items ?? [];
  const { works = [] } = results.data ?? {};
  // The catalog's author search also turns up stray records with nothing to their name.
  const authors = (results.data?.authors ?? []).filter((a) => a.workCount > 0);
  return (
    <div className="page">
      <h1>Search</h1>
      <SearchBox key={q} initial={q} />
      {!asked && (
        <p className="note">
          Type a title or an author, an ISBN, or the number a library files the book under: <code>lccn 76-24202</code>,{' '}
          <code>oclc 2798491</code> or an Open Library ID such as <code>OL81633W</code>.
        </p>
      )}
      {owned.length > 0 && (
        <section>
          <h2>In your library</h2>
          <ul className="works">
            {owned.map((i) => (
              <li key={i.id}>
                <Cover url={i.coverUrl} title={i.title} pages={i.pages} />
                <div className="work-text">
                  <strong>{i.isbn13 ? <Link href={`/book/${i.isbn13}`}>{i.title}</Link>
                    : /^OL\d+W$/.test(i.workKey ?? '') ? <Link href={`/title/${i.workKey}`}>{i.title}</Link> : i.title}</strong>
                  <span>{i.authorName}</span>
                  <span className="muted">{[STATE[i.status], i.location].filter(Boolean).join(', ')}</span>
                </div>
              </li>
            ))}
          </ul>
          {mine.data!.total > owned.length && (
            <p className="note">And {mine.data!.total - owned.length} more. <Link href={`/library?q=${encodeURIComponent(q)}`}>See them all in your library</Link>.</p>
          )}
        </section>
      )}
      {results.isLoading && <Loading>Searching Open Library…</Loading>}
      {results.isError && <p className="problem">{results.error.message}</p>}
      {results.data && !exact && !authors.length && !works.length && (
        <p className="empty">No catalog has a match. Check the spelling, or try the ISBN from the copyright page.</p>
      )}
      {authors.length > 0 && (
        <section>
          <h2>Authors</h2>
          <ul className="chips">
            {authors.slice(0, 5).map((a) => (
              <li key={a.key}><Link href={`/authors/${a.key}`}>{a.name}<small>{plural(a.workCount, 'title')}</small></Link></li>
            ))}
          </ul>
        </section>
      )}
      {works.length > 0 && (
        <section>
          <h2>Titles</h2>
          <ul className="works">
            {works.map((w) => (
              <li key={w.key}>
                <Link href={`/title/${w.key}`} tabIndex={-1} aria-hidden="true"><Cover url={coverById(w.coverId)} title={w.title} /></Link>
                <div className="work-text">
                  <strong><Link href={`/title/${w.key}`}>{w.title}</Link></strong>
                  <span>
                    {w.author && <Link href={`/authors/${w.author.key}`}>{w.author.name}</Link>}{w.year && ` ${w.year}`}
                  </span>
                  <span className="muted">{plural(w.editions, 'edition')}</span>
                </div>
                <WorkButtons work={w} author={w.author} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
