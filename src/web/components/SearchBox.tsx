import { useId, useState, type FormEvent } from 'react';
import { useLocation } from 'wouter';
import { lookUp } from '../lookUp.ts';

interface Props {
  initial?: string; button?: string;
  /** Something to say under the box that did not come from typing in it, such as a photo with no barcode. */
  problem?: string | null; onEdit?: () => void;
}

/** One box for everything: an ISBN opens its book, anything else is searched for. */
export function SearchBox({ initial = '', button = 'primary', problem = null, onEdit }: Props) {
  const id = useId();
  const [, go] = useLocation();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = lookUp(text);
    if ('path' in found) go(found.path); else setError(found.problem);
  };
  return (
    <form className="finder" role="search" onSubmit={submit} noValidate>
      <label htmlFor={id}>Title, author, ISBN or library number</label>
      <div className="finder-row">
        <input id={id} type="search" value={text} autoComplete="off" enterKeyHint="search" spellCheck={false}
          aria-describedby={`${id}-error`} onChange={(e) => { setText(e.target.value); setError(null); onEdit?.(); }} />
        <button className={`button ${button}`}>Search</button>
      </div>
      <p id={`${id}-error`} className="field-error" role="alert">{error ?? problem}</p>
    </form>
  );
}
