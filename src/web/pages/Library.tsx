import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { CONDITION_LABELS, type AuthorSummary, type Condition, type Item, type Status } from '../../shared/types.ts';
import { api, useLibraryActions, useStats } from '../api.ts';
import { Bookcase } from '../components/Bookcase.tsx';
import { Count } from '../components/Count.tsx';
import { Cover } from '../components/Cover.tsx';
import { Icon } from '../components/Icons.tsx';
import { ItemForm } from '../components/ItemForm.tsx';
import { money, plural, roundMoney } from '../format.ts';

const PAGE = 60;
const TABS: { status: Status; label: string }[] = [
  { status: 'have', label: 'Have' }, { status: 'want', label: 'Want' }, { status: 'sold', label: 'Sold' }, { status: 'skip', label: 'Skipped' },
];

type View = 'shelf' | 'list';
const VIEW = 'library-view';
const savedView = (): View => { try { return localStorage.getItem(VIEW) === 'list' ? 'list' : 'shelf'; } catch { return 'shelf'; } };

/** Asks once typing pauses, not for every letter. */
function useSettled(text: string, ms = 180): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => { const timer = setTimeout(() => setSettled(text), ms); return () => clearTimeout(timer); }, [text, ms]);
  return settled;
}

export default function Library() {
  const params = new URLSearchParams(useSearch());
  const [, go] = useLocation();
  const status = (TABS.find((t) => t.status === params.get('status')) ?? TABS[0]!).status;
  const author = params.get('author') ?? '';
  const sort = params.get('sort') ?? 'author';
  const [text, setText] = useState(params.get('q') ?? '');
  const query = useSettled(text.trim());
  const [view, setView] = useState(savedView);
  const [editing, setEditing] = useState<Item | null>(null);
  const stats = useStats();
  const authors = useQuery({ queryKey: ['library', 'authors'], queryFn: () => api<AuthorSummary[]>('/authors') });

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    go(`/library?${next}`, { replace: true });
  };
  // Kept in the address, so opening a book and coming back finds the same search.
  const asked = params.get('q') ?? '';
  useEffect(() => { if (query !== asked) set({ q: query }); }, [query]);
  const look = (next: View) => { setView(next); try { localStorage.setItem(VIEW, next); } catch { /* only this visit then */ } };
  const list = useInfiniteQuery({
    queryKey: ['library', 'items', status, author, sort, query],
    queryFn: ({ pageParam }) => api<{ items: Item[]; total: number }>(`/items?${new URLSearchParams({
      status, sort, limit: String(PAGE), offset: String(pageParam), ...(author ? { author } : {}), ...(query ? { q: query } : {}),
    })}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (pages.length * PAGE < last.total ? pages.length * PAGE : undefined),
    placeholderData: keepPreviousData,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const s = stats.data;
  // Fetches the next lot as the end of the shelf comes near.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const end = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!end.current || !hasNextPage || isFetchingNextPage) return;
    const watcher = new IntersectionObserver(([e]) => { if (e?.isIntersecting) void fetchNextPage(); }, { rootMargin: '700px' });
    watcher.observe(end.current);
    return () => watcher.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  return (
    <div className="page">
      <div className="section-head">
        <h1>Library</h1>
        <a href="/api/items/export" download>Export CSV</a>
      </div>
      {s && s.have > 0 && (
        <dl className="stats">
          <div><dt>Books</dt><dd><Count value={s.have} format={(n) => n.toLocaleString('en-US')} /></dd></div>
          <div><dt>Asking value{s.pricedCount < s.have && ` of ${s.pricedCount} priced`}</dt><dd><Count value={s.valueCents} format={roundMoney} /></dd></div>
          <div><dt>You paid</dt><dd><Count value={s.paidCents} format={roundMoney} /></dd></div>
          {s.sold > 0 && <div><dt>From {plural(s.sold, 'sale')}</dt><dd><Count value={s.soldCents} format={roundMoney} /></dd></div>}
        </dl>
      )}
      <div className="tab-row">
        <div className="tabs" role="group" aria-label="Show">
          {TABS.map((t) => (
            <button key={t.status} aria-pressed={t.status === status} onClick={() => set({ status: t.status })}>
              {t.label}{t.status !== 'skip' && s ? ` ${s[t.status].toLocaleString('en-US')}` : ''}
            </button>
          ))}
        </div>
        <div className="views" role="group" aria-label="View">
          <button aria-pressed={view === 'shelf'} aria-label="Shelves" title="Shelves" onClick={() => look('shelf')}><Icon name="shelf" /></button>
          <button aria-pressed={view === 'list'} aria-label="List" title="List" onClick={() => look('list')}><Icon name="list" /></button>
        </div>
      </div>
      <div className="filters">
        <label className="field grow"><span>Search</span><input type="search" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <label className="field"><span>Author</span>
          <select value={author} onChange={(e) => set({ author: e.target.value })}>
            <option value="">Everyone</option>
            {authors.data?.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}
            {author && authors.data && !authors.data.some((a) => a.key === author) && <option value={author}>{items[0]?.authorName ?? 'This author'}</option>}
          </select>
        </label>
        <label className="field"><span>Sort by</span>
          <select value={sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="author">Author</option><option value="title">Title</option><option value="value">Value</option><option value="added">Newest</option>
          </select>
        </label>
      </div>
      {list.isError && <p className="problem">{list.error.message}</p>}
      {list.isSuccess && !items.length && (
        <p className="empty">{query || author ? 'Nothing here matches those filters.' : <>Nothing here yet. <Link href="/">Scan a book</Link> to start.</>}</p>
      )}
      {view === 'list'
        ? <ul className="rows">{items.map((i) => <Row key={i.id} item={i} onEdit={() => setEditing(i)} />)}</ul>
        : items.length > 0 && <Bookcase key={`${status} ${sort} ${author}`} layout="wall" volumes={items.map((i) => ({
          key: i.id, title: i.title, coverUrl: i.coverUrl, pages: i.pages, status: i.status, href: i.isbn13 ? `/book/${i.isbn13}` : null, onOpen: () => setEditing(i),
          label: <span className="shelf-by">{i.authorName}<b>{priceOf(i)}</b></span>,
        }))} />}
      {list.hasNextPage && (
        <button ref={end} className="button outline more" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
          Show more ({(total - items.length).toLocaleString('en-US')} left)
        </button>
      )}
      {editing && <Editor item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** The one figure that matters for its state: what it is worth, what it would cost, or what it brought in. */
const priceOf = (i: Item) => { const cents = i.status === 'want' ? i.lowestCents : i.status === 'sold' ? i.soldCents : i.valueCents; return cents == null ? null : money(cents); };

function Row({ item, onEdit }: { item: Item; onEdit: () => void }) {
  const bargain = item.status === 'want' && item.targetCents != null && item.lowestCents != null && item.lowestCents <= item.targetCents;
  const details = [item.condition && CONDITION_LABELS[item.condition], item.location, item.notes].filter(Boolean).join(', ');
  const [amount, label] = item.status === 'want'
    ? [item.lowestCents, item.targetCents == null ? 'lowest' : `lowest, limit ${money(item.targetCents)}`]
    : item.status === 'sold' ? [item.soldCents, 'sold for']
    : [item.valueCents, item.paidCents == null ? 'typical' : `paid ${money(item.paidCents)}`];
  return (
    <li>
      {item.isbn13
        ? <Link href={`/book/${item.isbn13}`} tabIndex={-1} aria-hidden="true"><Cover url={item.coverUrl} title={item.title} pages={item.pages} /></Link>
        : <Cover url={item.coverUrl} title={item.title} pages={item.pages} />}
      <div className="row-text">
        <strong>{item.isbn13 ? <Link href={`/book/${item.isbn13}`}>{item.title}</Link> : item.title}</strong>
        <span>{item.authorKey ? <Link href={`/authors/${item.authorKey}`}>{item.authorName}</Link> : item.authorName}</span>
        {details && <span className="muted">{details}</span>}
      </div>
      <div className="row-price">
        {bargain && <span className="deal">In your budget</span>}
        <strong>{money(amount)}</strong><span className="muted">{label}</span>
      </div>
      <button className="button quiet" onClick={onEdit} aria-label={`Edit ${item.title}`}>Edit</button>
    </li>
  );
}

function Editor({ item, onClose }: { item: Item; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<Status>(item.status);
  const [condition, setCondition] = useState<Condition | null>(item.condition);
  const { change, remove } = useLibraryActions();
  // Where the press began. Selecting text and letting go outside the box also counts as a click on the backdrop, and must not close it.
  const pressedOutside = useRef(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} onClose={() => setTimeout(onClose, 220)} onPointerDown={(e) => { pressedOutside.current = e.target === dialog.current; }}
      onClick={(e) => { if (pressedOutside.current && e.target === dialog.current) dialog.current.close(); }} aria-labelledby="edit-title">
      <div className="dialog-body">
        <h2 id="edit-title">{item.title}</h2>
        <div className="tabs" role="group" aria-label="Status">
          {TABS.map((t) => <button key={t.status} aria-pressed={t.status === status} onClick={() => setStatus(t.status)}>{t.status === 'skip' ? 'Skip' : t.label}</button>)}
        </div>
        <ItemForm status={status} item={item} condition={condition} onCondition={setCondition} submitLabel="Save" busy={change.isPending}
          onSubmit={(fields) => change.mutate({ id: item.id, status, ...fields }, { onSuccess: () => dialog.current?.close() })}>
          <button type="button" className="button quiet" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="button quiet danger" onClick={() => { remove.mutate(item); dialog.current?.close(); }}>Remove</button>
        </ItemForm>
      </div>
    </dialog>
  );
}
