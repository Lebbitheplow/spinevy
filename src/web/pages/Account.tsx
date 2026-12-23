import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Person, User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Password } from '../components/Password.tsx';
import { showToast } from '../components/Toast.tsx';
import { plural } from '../format.ts';
import { useInstall } from '../install.ts';
import { useSwitchUser } from '../session.ts';

function SignOut() {
  const switchUser = useSwitchUser();
  const signOut = useMutation({
    mutationFn: () => api('/auth/logout', 'POST'), onSuccess: () => switchUser(null), onError: (e) => showToast(e.message),
  });
  return <button className="button outline" onClick={() => signOut.mutate()}>Sign out</button>;
}

export default function Account({ user }: { user: User }) {
  return (
    <div className="page">
      <div className="section-head">
        <h1>{user.username}</h1>
        <SignOut />
      </div>
      <Install />
      {user.role === 'admin' && <People />}
      <ChangePassword user={user} />
    </div>
  );
}

function Install() {
  const way = useInstall();
  if (!way) return null;
  return (
    <section>
      <h2>Install the app</h2>
      {way.kind === 'button'
        ? <div className="own-actions"><p className="note">Opens full screen from your home screen, like any other app.</p>
            <button className="button primary" onClick={way.install}>Install Spinevy</button></div>
        : <p className="note">Open the Share menu and choose “Add to Home Screen”.</p>}
    </section>
  );
}

/** All that someone sees while their password is still the one the admin picked for them. */
export function OwnPassword({ user }: { user: User }) {
  return (
    <div className="page">
      <div className="section-head">
        <h1>Welcome, {user.username}</h1>
        <SignOut />
      </div>
      <ChangePassword user={user} given />
    </div>
  );
}

function ChangePassword({ user, given = false }: { user: User; given?: boolean }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const switchUser = useSwitchUser();
  const change = useMutation({
    mutationFn: () => api('/password', 'POST', { current, next }),
    onSuccess: () => {
      setCurrent(''); setNext('');
      showToast(given ? 'Password saved. This is now yours alone.' : 'Password changed. Your other devices are signed out.');
      if (given) switchUser({ ...user, mustChangePassword: false });
    },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); change.mutate(); };
  return (
    <section>
      <h2>{given ? 'Choose your own password' : 'Change your password'}</h2>
      {given && <p className="note">The password you signed in with was picked for you. Replace it with one only you know, and your library opens.</p>}
      <form className="narrow account-form" onSubmit={submit}>
        <input className="visually-hidden" name="username" value={user.username} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />
        <Password label={given ? 'The password you were given' : 'Current password'} name="current" value={current} onChange={setCurrent} autoComplete="current-password" />
        <Password label="New password, at least 10 characters" name="next" value={next} onChange={setNext} autoComplete="new-password" />
        {change.isError && <p className="field-error" role="alert">{change.error.message}</p>}
        <div className="form-actions"><button className="button primary" disabled={change.isPending}>Change password</button></div>
      </form>
    </section>
  );
}

function People() {
  const client = useQueryClient();
  const people = useQuery({ queryKey: ['people'], queryFn: () => api<Person[]>('/people') });
  const [username, setUsername] = useState('');
  const [link, setLink] = useState<{ username: string; url: string } | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['people'] });
  // The link is made for the address this page was opened at, so it works wherever this one does.
  const show = (who: string, token: string) => setLink({ username: who, url: `${window.location.origin}/join#${token}` });
  const invite = useMutation({
    mutationFn: () => api<{ user: User; token: string }>('/people', 'POST', { username }),
    onSuccess: ({ user, token }) => { setUsername(''); show(user.username, token); return refresh(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); invite.mutate(); };
  return (
    <section>
      <h2>People</h2>
      {people.isError && <p className="problem">{people.error.message}</p>}
      <ul className="people">{people.data?.map((p) => <PersonRow key={p.id} person={p} refresh={refresh} onLink={show} />)}</ul>
      <h3>Invite a person</h3>
      <form className="add-person" onSubmit={submit}>
        <label className="field"><span>Username for them</span>
          <input name="invite-username" value={username} autoComplete="off" autoCapitalize="none" spellCheck={false} required onChange={(e) => setUsername(e.target.value)} />
        </label>
        <button className="button primary" disabled={invite.isPending}>Make invite link</button>
      </form>
      {invite.isError && <p className="field-error" role="alert">{invite.error.message}</p>}
      {link && <InviteLink key={link.url} {...link} onDone={() => setLink(null)} />}
      <p className="note">Each person gets a private library. Send them their link and they choose their own password, which you never see.</p>
    </section>
  );
}

/** Shown once, straight after the link is made: only its fingerprint is kept, so it cannot be looked up again. */
function InviteLink({ username, url, onDone }: { username: string; url: string; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); showToast('Link copied'); }
    catch { showToast('Copying is blocked here. Select the link and copy it by hand.'); }
  };
  const share = () => { void navigator.share({ title: 'Spinevy', text: `Your Spinevy sign-in link, ${username}. It works once.`, url }).catch(() => {}); };
  return (
    <div className="invite-link" ref={box}>
      <h3>Link for {username}</h3>
      <p>Send this to {username}. It opens a page where they choose their own password. It works once, lasts 7 days, and will not be shown here again.</p>
      <input readOnly value={url} aria-label={`Link for ${username}`} onFocus={(e) => e.target.select()} />
      <div className="form-actions">
        <button className="button primary" onClick={() => void copy()}>Copy link</button>
        {typeof navigator.share === 'function' && <button className="button outline" onClick={share}>Share</button>}
        <button className="button quiet" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

interface RowProps { person: Person; refresh: () => Promise<void>; onLink: (username: string, token: string) => void }

function PersonRow({ person, refresh, onLink }: RowProps) {
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState('');
  const act = useMutation({
    mutationFn: ({ method, path = '', body }: { method: string; path?: string; body?: unknown; done: string }) => api(`/people/${person.id}${path}`, method, body),
    onSuccess: (_, { done }) => { setResetting(false); setPassword(''); showToast(done); return refresh(); },
    onError: (e) => showToast(e.message),
  });
  const save = (e: FormEvent) => {
    e.preventDefault();
    act.mutate({ method: 'POST', path: '/password', body: { password }, done: `New password saved. ${person.username} is signed out everywhere and will choose their own at the next sign-in.` });
  };
  const { username, disabled, invited } = person;
  const again = useMutation({
    mutationFn: () => api<{ token: string }>(`/people/${person.id}/link`, 'POST'),
    onSuccess: ({ token }) => onLink(username, token), onError: (e) => showToast(e.message),
  });
  return (
    <li>
      <div>
        <strong>{username}</strong>
        <span className="muted">{[person.role === 'admin' && 'admin', plural(person.books, 'book'), invited && 'invited, has not joined yet', person.mustChangePassword && 'has not chosen a password yet', disabled && 'turned off'].filter(Boolean).join(', ')}</span>
      </div>
      {person.role !== 'admin' && (
        <div className="person-actions">
          {invited
            ? <button className="button quiet" disabled={again.isPending} onClick={() => again.mutate()}>New link</button>
            : <button className="button quiet" onClick={() => setResetting(!resetting)} aria-expanded={resetting}>New password</button>}
          {(!invited || disabled) && (
            <button className="button quiet" disabled={act.isPending}
              onClick={() => act.mutate({ method: 'PATCH', body: { disabled: !disabled }, done: disabled ? `${username} can sign in again` : `${username} is signed out and cannot sign in` })}>
              {disabled ? 'Turn on' : 'Turn off'}
            </button>
          )}
          {person.canDelete && <button className="button quiet delete" disabled={act.isPending} onClick={() => act.mutate({ method: 'DELETE', done: `Deleted ${username}` })}>Delete</button>}
        </div>
      )}
      {resetting && (
        <form className="add-person" onSubmit={save}>
          <Password label={`New password for ${username}`} name="reset" value={password} onChange={setPassword} autoComplete="new-password" />
          <button className="button primary" disabled={act.isPending}>Save password</button>
        </form>
      )}
    </li>
  );
}
