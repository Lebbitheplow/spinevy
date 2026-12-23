import { useId, useState } from 'react';

interface Props { label: string; name: string; value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password' | 'off' }

export function Password({ label, name, value, onChange, autoComplete }: Props) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password">
        <input id={id} name={name} type={shown ? 'text' : 'password'} value={value} required maxLength={200} autoCapitalize="none" spellCheck={false}
          autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="button quiet" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}
