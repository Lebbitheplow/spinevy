import type { CSSProperties } from 'react';
import { CONDITION_LABELS, CONDITIONS, type Condition, type PriceReport } from '../../shared/types.ts';
import { ago, money, plural } from '../format.ts';

interface Props { report: PriceReport; selected: Condition | null; onSelect: (condition: Condition) => void }

/** One row per condition on a shared scale. A few wild asking prices must not flatten every other bar. */
export function PriceLadder({ report, selected, onSelect }: Props) {
  const points = CONDITIONS.flatMap((c) => report.points.find((p) => p.condition === c && p.kind === 'ask') ?? []);
  if (!points.length) return null;
  const highest = Math.max(...points.map((p) => p.high));
  // With only a few listings one wild price drags the upper quarter up too, so the typical price limits it.
  const cap = Math.min(highest, Math.max(...points.map((p) => Math.min(p.p75, p.median * 2))) * 1.8);
  const at = (cents: number) => `${(Math.min(cents, cap) / cap) * 100}%`;
  return (
    <div className="ladder">
      <table>
        <thead>
          <tr><th scope="col">Condition</th><th scope="col">Lowest</th><th scope="col" className="bar-head">Range</th>
            <th scope="col">Typical</th><th scope="col">Highest</th></tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={p.condition} className={selected === p.condition ? 'chosen' : ''} style={{ '--i': i } as CSSProperties}>
              <th scope="row">
                <button onClick={() => onSelect(p.condition)} aria-pressed={selected === p.condition}>{CONDITION_LABELS[p.condition]}</button>
                <small>{plural(p.count, 'listing')}</small>
              </th>
              <td data-label="Lowest">
                {p.url?.startsWith('https://') ? <a href={p.url} target="_blank" rel="noreferrer">{money(p.low)}</a> : money(p.low)}
              </td>
              <td className="bar-cell">
                <div className="bar" title={`Half of the listings are between ${money(p.p25)} and ${money(p.p75)}`}>
                  <i className="whisker" style={{ left: at(p.low), right: `calc(100% - ${at(p.high)})` }} />
                  <i className="box" style={{ left: at(p.p25), right: `calc(100% - ${at(p.p75)})` }} />
                  <i className="tick" style={{ left: at(p.median) }} />
                  {p.high > cap && <i className="beyond" />}
                </div>
              </td>
              <td data-label="Typical" className="typical">{money(p.median)}</td>
              <td data-label="Highest">{money(p.high)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        Asking prices on {report.label} including shipping, checked {ago(report.fetchedAt)}. The thick bar holds the middle half of
        listings and the mark on it is the typical price.
        {report.excluded > 0 && ` Left out ${plural(report.excluded, 'listing')}: lots, signed copies, or no condition or shipping cost given.`}
        {report.source === 'booksrun-shop' && ' A lowest price opens BooksRun with that copy in your cart.'}
      </p>
    </div>
  );
}
