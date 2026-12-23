import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import type { AuthorSummary } from '../../shared/types.ts';
import { api } from '../api.ts';

export default function Authors() {
  const [, go] = useLocation();
  const [name, setName] = useState('');
  const authors = useQuery({ queryKey: ['library', 'authors'], queryFn: () => api<AuthorSummary[]>('/authors') });
  const submit = (e: FormEvent) => { e.preventDefault(); if (name.trim().length > 1) go(`/find?q=${encodeURIComponent(name.trim())}`); };
  return (
    <div className="page">
      <h1>Authors</h1>
      <form className="finder" onSubmit={submit}>
        <label htmlFor="author">Find an author to collect</label>
        <div className="finder-row"><input id="author" value={name} onChange={(e) => setName(e.target.value)} /><button className="button primary">Find</button></div>
      </form>
      {authors.isError && <p className="problem">{authors.error.message}</p>}
      {authors.data?.length === 0 && <p className="empty">Authors appear here once you add one of their books or follow them.</p>}
      <ul className="author-list">
        {authors.data?.map((a) => (
          <li key={a.key}><Link href={`/authors/${a.key}`}>
            <strong>{a.name}</strong>
            <span className="mini-shelf" aria-hidden="true">
              {Array.from({ length: Math.min(a.have, 14) }, (_, i) => <i key={`h${i}`} className="mini-have" />)}
              {Array.from({ length: Math.min(a.want, 8) }, (_, i) => <i key={`w${i}`} className="mini-want" />)}
            </span>
            <span className="muted">{a.have} on the shelf{a.want > 0 && `, ${a.want} wanted`}</span>
          </Link></li>
        ))}
      </ul>
    </div>
  );
}
