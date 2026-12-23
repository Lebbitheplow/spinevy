import { useId, useState, type FormEvent } from 'react';
import { CONDITION_LABELS, CONDITIONS, type Condition, type Item, type Status } from '../../shared/types.ts';
import { usePlaces } from '../api.ts';
import { parseMoney } from '../format.ts';

export type ItemFields = Pick<Item, 'condition' | 'paidCents' | 'soldCents' | 'targetCents' | 'location' | 'notes'>;

export function ConditionPicker({ value, onChange }: { value: Condition | null; onChange: (c: Condition) => void }) {
  const name = useId();
  return (
    <fieldset className="conditions">
      <legend>Condition</legend>
      <div>
        {CONDITIONS.map((c) => (
          <label key={c}><input type="radio" name={name} checked={value === c} onChange={() => onChange(c)} /><span>{CONDITION_LABELS[c]}</span></label>
        ))}
      </div>
    </fieldset>
  );
}

const asText = (cents: number | null | undefined) => (cents == null ? '' : (cents / 100).toFixed(2));

interface Props {
  status: Status; item?: Item; condition: Condition | null; onCondition: (c: Condition) => void;
  submitLabel: string; busy: boolean; onSubmit: (fields: ItemFields) => void; children?: React.ReactNode;
}

/** The same fields whether adding a copy or editing one; which money field shows depends on the status. */
export function ItemForm({ status, item, condition, onCondition, submitLabel, busy, onSubmit, children }: Props) {
  const id = useId();
  const [paid, setPaid] = useState(asText(item?.paidCents));
  const [sold, setSold] = useState(asText(item?.soldCents));
  const [target, setTarget] = useState(asText(item?.targetCents));
  const [location, setLocation] = useState(item?.location ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [bad, setBad] = useState<string | null>(null);
  const places = usePlaces();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const [paidCents, soldCents, targetCents] = [paid, sold, target].map(parseMoney);
    if (paidCents === undefined || soldCents === undefined || targetCents === undefined) {
      setBad('Enter prices as dollars, like 4.50.');
      return;
    }
    setBad(null);
    onSubmit({ condition, paidCents, soldCents, targetCents, location, notes });
  };
  const price = (label: string, value: string, set: (v: string) => void) => (
    <label className="field"><span>{label}</span>
      <span className="dollar"><input inputMode="decimal" value={value} placeholder="0.00" onChange={(e) => set(e.target.value)} /></span>
    </label>
  );
  return (
    <form className="item-form" onSubmit={submit}>
      {status !== 'want' && status !== 'skip' && <ConditionPicker value={condition} onChange={onCondition} />}
      <div className="fields">
        {status === 'want' && price('Most you would pay', target, setTarget)}
        {(status === 'have' || status === 'sold') && price('You paid', paid, setPaid)}
        {status === 'sold' && price('Sold for', sold, setSold)}
        {status === 'have' && (
          <label className="field"><span>Where it is kept</span>
            <input value={location} maxLength={120} list={`${id}-places`} onChange={(e) => setLocation(e.target.value)} />
            <datalist id={`${id}-places`}>{places.data?.map((p) => <option key={p} value={p} />)}</datalist>
          </label>
        )}
        <label className="field wide"><span>Notes</span>
          <input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      {bad && <p className="field-error" role="alert">{bad}</p>}
      <div className="form-actions"><button className="button primary" disabled={busy}>{submitLabel}</button>{children}</div>
    </form>
  );
}
