import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { toIsbn10 } from '../../shared/isbn.ts';
import { CONDITION_LABELS, type Book as BookData, type BookPrices, type Condition, type Item, type Lookup, type WorkEditions } from '../../shared/types.ts';
import { api, ApiError, useLibraryActions, useStatus } from '../api.ts';
import { HeroBook } from '../components/HeroBook.tsx';
import { ItemForm, type ItemFields } from '../components/ItemForm.tsx';
import { Loading } from '../components/Loading.tsx';
import { Prices } from '../components/Prices.tsx';
import { showToast } from '../components/Toast.tsx';
import { capital, money, plural } from '../format.ts';

/** Whatever the page before already knew about this book, so it is on screen before the server has answered. */
function alreadyKnown(client: QueryClient, isbn: string): Lookup | undefined {
  const blank = { isbn13: isbn, subtitle: null, publisher: null, published: null, pages: null, format: null, workKey: null };
  for (const [, data] of client.getQueriesData<any>({ queryKey: ['library'] })) {
    const items: Item[] = data?.pages?.flatMap((p: { items: Item[] }) => p.items) ?? (Array.isArray(data?.items) && !data.book ? data.items : []);
    const mine = items.filter((i) => i.isbn13 === isbn);
    if (mine[0]) {
      const { title, authorKey, authorName, coverUrl, workKey, pages } = mine[0];
      return { book: { ...blank, title, coverUrl, workKey, pages, authors: authorKey ? [{ key: authorKey, name: authorName }] : [] }, items: mine };
    }
    const edition = Array.isArray(data?.editions) ? (data as WorkEditions).editions.find((e) => e.isbn13 === isbn) : undefined;
    if (edition) return { book: { ...blank, title: edition.title, coverUrl: edition.coverUrl, publisher: edition.publisher, published: edition.published, format: edition.format, workKey: data.key, authors: [] }, items: [] };
  }
  return undefined;
}

export default function Book({ isbn }: { isbn: string }) {
  const client = useQueryClient();
  const lookup = useQuery({
    queryKey: ['library', 'book', isbn], queryFn: () => api<Lookup>(`/books/${isbn}`), placeholderData: () => alreadyKnown(client, isbn),
  });
  if (lookup.isPending) return <div className="page"><Loading>Looking up {isbn}…</Loading></div>;
  if (lookup.isError) {
    return lookup.error instanceof ApiError && lookup.error.status === 404
      ? <Unknown isbn={isbn} />
      : <div className="page"><p className="problem">{lookup.error.message}</p><button className="button outline" onClick={() => lookup.refetch()}>Try again</button></div>;
  }
  return <Found {...lookup.data} settled={!lookup.isPlaceholderData} />;
}

function Found({ book, items, settled }: Lookup & { settled: boolean }) {
  const [condition, setCondition] = useState<Condition>('good');
  const [mode, setMode] = useState<'have' | 'want' | null>(null);
  const [, go] = useLocation();
  const status = useStatus();
  const { add } = useLibraryActions();
  // Until the server has said which sources it has, there is nothing to warn about.
  const connected = !status.data || status.data.demo || !!status.data?.sources.some((s) => s.connected && s.id !== 'googlebooks');
  const prices = useQuery({
    queryKey: ['library', 'prices', book.isbn13], queryFn: () => api<BookPrices>(`/books/${book.isbn13}/prices`),
    staleTime: 600_000, enabled: settled,
  });
  const save = (fields: ItemFields) => {
    const { soldCents: _, ...rest } = fields;
    add.mutate({ ...rest, status: mode!, isbn13: book.isbn13, condition: mode === 'have' ? condition : null }, {
      onSuccess: () => { showToast(mode === 'have' ? 'Added to your library' : 'Added to your wants'); setMode(null); },
    });
  };
  const details = [capital(book.format), book.publisher, book.published, book.pages && plural(book.pages, 'page')].filter(Boolean);
  return (
    <div className="book">
      <section className="book-head">
        <HeroBook book={book} />
        <div>
          <h1>{book.title}</h1>
          <p className="by">
            {book.authors.length ? book.authors.map((a, i) => <span key={a.key}>{i > 0 && ', '}<Link href={`/authors/${a.key}`}>{a.name}</Link></span>) : settled && 'Author unknown'}
          </p>
          <p className="details">{details.join(' · ')}</p>
          <p className="details">ISBN {book.isbn13}</p>
          {book.workKey && <p className="details"><Link href={`/title/${book.workKey}`}>Other editions</Link></p>}
        </div>
      </section>
      <section className="book-own">
        <Owned items={items} book={book} />
        {mode ? (
          <ItemForm status={mode} condition={condition} onCondition={setCondition} busy={add.isPending}
            submitLabel={mode === 'have' ? 'Add to library' : 'Add to wants'} onSubmit={save}>
            <button type="button" className="button quiet" onClick={() => setMode(null)}>Cancel</button>
          </ItemForm>
        ) : (
          <div className="own-actions">
            <button className="button primary" onClick={() => setMode('have')}>
              {items.some((i) => i.status === 'have') ? 'Add another copy' : 'I have it'}
            </button>
            {!items.some((i) => i.status === 'want') && <button className="button outline" onClick={() => setMode('want')}>I want it</button>}
            <button className="button outline" onClick={() => go('/')}>Scan next</button>
          </div>
        )}
      </section>
      <section className="book-prices">
        <Prices book={book} query={prices} connected={connected} condition={condition} onCondition={setCondition} />
        <Elsewhere book={book} />
      </section>
    </div>
  );
}

function Owned({ items, book }: { items: Item[]; book: BookData }) {
  const { remove } = useLibraryActions();
  if (!items.length) return <p className="verdict">Not in your library.</p>;
  const have = items.filter((i) => i.status === 'have');
  const want = items.find((i) => i.status === 'want');
  return (
    <>
      <p className={`verdict ${have.length ? 'verdict-have' : want ? 'verdict-want' : ''}`}>
        {have.length ? `You have ${plural(have.length, 'copy', 'copies')}.` : want ? 'You want this one.' : items[0]!.status === 'sold' ? 'You sold this one.' : 'You marked this to skip.'}
      </p>
      <ul className="copies">
        {items.map((i) => (
          <li key={i.id}>
            <span>
              {[i.condition && CONDITION_LABELS[i.condition], i.location, i.paidCents != null && `paid ${money(i.paidCents)}`,
                i.status === 'sold' && `sold ${i.soldCents == null ? '' : `for ${money(i.soldCents)}`}`,
                i.status === 'want' && (i.targetCents == null ? 'on your want list' : `pay up to ${money(i.targetCents)}`),
                i.isbn13 && i.isbn13 !== book.isbn13 && 'another edition', !i.isbn13 && 'any edition', i.notes].filter(Boolean).join(', ')}
            </span>
            <button className="link" onClick={() => remove.mutate(i)}>Remove</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Elsewhere({ book }: { book: BookData }) {
  const isbn10 = toIsbn10(book.isbn13);
  return (
    <p className="elsewhere">
      Check by hand:{' '}
      <a href={`https://www.ebay.com/sch/i.html?_nkw=${book.isbn13}&LH_Sold=1&LH_Complete=1`} target="_blank" rel="noreferrer">eBay sold prices</a>
      <a href={`https://www.abebooks.com/servlet/SearchResults?isbn=${book.isbn13}&sortby=17`} target="_blank" rel="noreferrer">AbeBooks</a>
      {isbn10 && <a href={`https://www.amazon.com/dp/${isbn10}`} target="_blank" rel="noreferrer">Amazon</a>}
    </p>
  );
}

function Unknown({ isbn }: { isbn: string }) {
  const client = useQueryClient();
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const create = useMutation({
    mutationFn: () => api<Lookup>(`/books/${isbn}`, 'POST', { title, author }),
    onSuccess: (data) => client.setQueryData(['library', 'book', isbn], data),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (title.trim()) create.mutate(); };
  return (
    <form className="page narrow" onSubmit={submit}>
      <h1>No catalog has {isbn}</h1>
      <p>It may be a small press or an older printing. Type in the title and you can still price it and shelve it.</p>
      <label className="field"><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} required /></label>
      <label className="field"><span>Author</span><input value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
      {create.isError && <p className="problem">{create.error.message}</p>}
      <div className="form-actions"><button className="button primary" disabled={create.isPending}>Add this book</button><Link href="/" className="button quiet">Back to Scan</Link></div>
    </form>
  );
}
