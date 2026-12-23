import { useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import type { Edition, WorkEditions } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { Loading } from '../components/Loading.tsx';
import { capital, plural } from '../format.ts';

const languages = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
/** Catalogs write languages as three-letter codes; English is the usual case and goes unsaid. */
function language(code: string | null): string | null {
  if (!code || code === 'eng') return null;
  try { return languages.of(code) ?? code.toUpperCase(); } catch { return code.toUpperCase(); }
}
const details = (e: Edition) => [capital(e.format), e.publisher, e.published, language(e.language)].filter(Boolean).join(' · ');

/** The printings of one title. Prices belong to a printing, so this is the step between a title and its prices. */
export default function Title({ id }: { id: string }) {
  const work = useQuery({
    queryKey: ['library', 'title', id], staleTime: 300_000, queryFn: () => api<WorkEditions>(`/works/${id}/editions`),
  });
  if (work.isPending) return <div className="page"><Loading>Finding editions…</Loading></div>;
  if (work.isError) return <p className="problem page">{work.error.message}</p>;
  const { title, total, editions } = work.data;
  return (
    <div className="page">
      <div>
        <h1>{title}</h1>
        <p className="tally">{plural(total, 'edition')} on file, <strong>{editions.length}</strong> listed here</p>
      </div>
      {editions.length > 0
        ? <p className="note">Prices differ from one edition to the next. Pick the one in your hands: its ISBN is by the barcode or on the copyright page.</p>
        : <p className="empty">None of these editions has an ISBN on file, so there is nothing to price. You can still mark the title from the search results.</p>}
      <ul className="works">
        {editions.map((e) => (
          <li key={e.isbn13}>
            <Link href={`/book/${e.isbn13}`} tabIndex={-1} aria-hidden="true"><Cover url={e.coverUrl} title={e.title} /></Link>
            <div className="work-text">
              <strong><Link href={`/book/${e.isbn13}`}>{e.title}</Link></strong>
              <span>{details(e) || 'No details on file'}</span>
              <span className="muted">ISBN {e.isbn13}</span>
            </div>
          </li>
        ))}
      </ul>
      {total > editions.length && editions.length > 0 && (
        <p className="note">Editions without an ISBN are left out, and very long lists are cut short. If yours is missing, <Link href="/find">search for its ISBN</Link>.</p>
      )}
    </div>
  );
}
