import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { CONDITION_LABELS, CONDITIONS, type Book, type BookPrices, type Condition } from '../../shared/types.ts';
import { mostListed } from '../../shared/prices.ts';
import { api, useStatus } from '../api.ts';
import { ago, dayName, money, parseMoney } from '../format.ts';
import { Count } from './Count.tsx';
import { Loading } from './Loading.tsx';
import { PriceLadder } from './PriceLadder.tsx';
import { showToast } from './Toast.tsx';

interface Props {
  book: Book; query: UseQueryResult<BookPrices>; connected: boolean;
  condition: Condition; onCondition: (c: Condition) => void;
}

export function Prices({ book, query, connected, condition, onCondition }: Props) {
  const client = useQueryClient();
  const status = useStatus();
  const [checking, setChecking] = useState(false);
  const path = `/books/${book.isbn13}/prices`;
  const reload = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ['library'] });
      return true;
    } catch (error) { showToast(error instanceof Error ? error.message : 'That did not work.'); return false; }
  };
  const recheck = async () => {
    setChecking(true);
    await reload(async () => client.setQueryData(['library', 'prices', book.isbn13], await api<BookPrices>(`${path}?refresh=1`)));
    setChecking(false);
  };
  if (query.isPending) return <Loading>Checking prices…</Loading>;
  if (query.isError) return <p className="problem">{query.error.message}</p>;

  const { reports, manual, history, errors } = query.data;
  const asks = reports.flatMap((r) => r.points.filter((p) => p.kind === 'ask'));
  const buyback = reports.flatMap((r) => r.points.filter((p) => p.kind === 'buyback').map((p) => ({ ...p, label: r.label, at: r.fetchedAt })));
  const shops = [...new Set(status.data?.sources.filter((s) => s.connected && s.id !== 'googlebooks').map((s) => s.label))].join(' or ') || 'the shops checked';
  const chosen = mostListed(asks, condition);
  const low = asks.length ? asks.reduce((a, b) => (b.low < a.low ? b : a)) : null;
  const high = asks.length ? asks.reduce((a, b) => (b.high > a.high ? b : a)) : null;
  const trend = history.filter((h) => h.condition === condition);

  return (
    <>
      <div className="section-head">
        <h2>Prices</h2>
        {connected && <button className="link" onClick={() => void recheck()} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>}
      </div>
      {errors.map((e) => <p className="problem" key={e.source}>{e.message}</p>)}
      {!connected && <Connect />}
      {low && high && (
        <div className="headline">
          {chosen ? (
            <p className="price-tag"><span>{CONDITION_LABELS[condition]}</span><strong><Count value={chosen.median} format={money} /></strong><span>typical</span></p>
          ) : <p className="price-tag"><span>{CONDITION_LABELS[condition]}</span><strong>None</strong><span>listed now</span></p>}
          <dl>
            <div><dt>Lowest of all</dt><dd>{money(low.low)} <small>{CONDITION_LABELS[low.condition]}</small></dd></div>
            <div><dt>Highest of all</dt><dd>{money(high.high)} <small>{CONDITION_LABELS[high.condition]}</small></dd></div>
          </dl>
        </div>
      )}
      {reports.map((r) => <PriceLadder key={r.source} report={r} selected={condition} onSelect={onCondition} />)}
      {connected && !asks.length && !errors.length && (
        <p className="empty">
          {reports.some((r) => r.excluded > 0)
            ? 'The copies for sale right now do not state their condition or full cost, so there is no fair price to show.'
            : `No copies for sale at ${shops} right now.`} Try the links below for past sales.
        </p>
      )}
      {trend.length > 1 && trend[0]!.median !== trend.at(-1)!.median && (
        <p className="note">Typical price for {CONDITION_LABELS[condition]}: {money(trend[0]!.median)} on {dayName(trend[0]!.day)}, {money(trend.at(-1)!.median)} on {dayName(trend.at(-1)!.day)}.</p>
      )}
      {buyback.length > 0 && (
        <div className="buyback">
          <h3>Cash offer today</h3>
          <ul>{buyback.map((p) => <li key={p.condition}><span>{CONDITION_LABELS[p.condition]}</span><strong>{money(p.high)}</strong></li>)}</ul>
          <p className="note">{buyback[0]!.label}, checked {ago(buyback[0]!.at)}. BooksRun calls its lowest accepted grade “Average”.</p>
        </div>
      )}
      <Notes manual={manual} condition={condition}
        add={(body) => reload(() => api(path, 'POST', body))} remove={(id) => reload(() => api(`${path}/${id}`, 'DELETE'))} />
    </>
  );
}

function Connect() {
  const status = useStatus();
  const missing = status.data?.sources.filter((s) => !s.connected && s.id !== 'googlebooks') ?? [];
  return (
    <div className="connect">
      <h3>No price source is connected yet</h3>
      <p>Add a key to the settings file on the server and restart Spinevy. Until then, use the links below and note the prices you see.</p>
      <ul>{missing.map((s) => <li key={s.id}><strong>{s.label}</strong> {s.gives}</li>)}</ul>
    </div>
  );
}

interface NoteProps {
  manual: BookPrices['manual']; condition: Condition;
  add: (body: { condition: Condition; kind: 'ask' | 'sold'; cents: number; place: string }) => Promise<boolean>;
  remove: (id: number) => Promise<boolean>;
}

function Notes({ manual, condition, add, remove }: NoteProps) {
  const [price, setPrice] = useState('');
  const [place, setPlace] = useState('');
  const [grade, setGrade] = useState<Condition | null>(null);
  const [kind, setKind] = useState<'ask' | 'sold'>('sold');
  const [bad, setBad] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = parseMoney(price);
    if (!cents) { setBad(true); return; }
    // Only cleared once it is safely noted, so a dropped connection never loses what was typed.
    if (await add({ condition: grade ?? condition, kind, cents, place })) setPrice('');
  };
  return (
    <details className="notes" open={manual.length > 0}>
      <summary>Prices you have seen{manual.length > 0 && ` (${manual.length})`}</summary>
      <ul className="copies">
        {manual.map((m) => (
          <li key={m.id}>
            <span><strong>{money(m.cents)}</strong> {m.kind === 'sold' ? 'sold' : 'asking'}, {CONDITION_LABELS[m.condition]}{m.place && `, ${m.place}`}, {ago(m.seenAt)}</span>
            <button className="link" onClick={() => void remove(m.id)}>Remove</button>
          </li>
        ))}
      </ul>
      <form className="fields" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Price</span><span className="dollar"><input inputMode="decimal" value={price} placeholder="0.00" onChange={(e) => { setPrice(e.target.value); setBad(false); }} /></span></label>
        <label className="field"><span>Type</span><select value={kind} onChange={(e) => setKind(e.target.value as 'ask' | 'sold')}><option value="sold">Sold for</option><option value="ask">Asking</option></select></label>
        <label className="field"><span>Condition</span><select value={grade ?? condition} onChange={(e) => setGrade(e.target.value as Condition)}>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}</select></label>
        <label className="field"><span>Where</span><input value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} /></label>
        <button className="button outline">Note price</button>
      </form>
      {bad && <p className="field-error" role="alert">Enter the price as dollars, like 4.50.</p>}
    </details>
  );
}
