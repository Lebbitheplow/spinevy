import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import type { LinkKind, User } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Loading } from '../components/Loading.tsx';
import { Password } from '../components/Password.tsx';
import { useSwitchUser } from '../session.ts';

export function SignIn() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const switchUser = useSwitchUser();
  const login = useMutation({
    mutationFn: () => api<{ user: User }>('/auth/login', 'POST', { username, password }),
    onSuccess: ({ user }) => switchUser(user),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); login.mutate(); };
  return (
    <form className="page narrow account-form" onSubmit={submit}>
      <img className="crest" src="/logo.svg" alt="" width="132" height="132" />
      <h1>Sign in</h1>
      <label className="field"><span>Username</span>
        <input name="username" value={username} autoComplete="username" autoCapitalize="none" spellCheck={false} required onChange={(e) => setUsername(e.target.value)} />
      </label>
      <Password label="Password" name="password" value={password} onChange={setPassword} autoComplete="current-password" />
      {login.isError && <p className="field-error" role="alert">{login.error.message}</p>}
      <div className="form-actions"><button className="button primary" disabled={login.isPending}>Sign in</button></div>
      <p className="note">No account, or forgot your password? Ask whoever runs this library.</p>
    </form>
  );
}

/** Where invitations and the links printed on the server lead. The token sits after the #, so it never reaches server logs. */
export function Join() {
  const [token] = useState(() => window.location.hash.slice(1));
  const [, go] = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const switchUser = useSwitchUser();
  const link = useQuery({
    queryKey: ['link', token], staleTime: Infinity, gcTime: 0,
    queryFn: () => api<{ kind: LinkKind; username: string | null }>('/auth/link', 'POST', { token }),
  });
  const join = useMutation({
    mutationFn: () => api<{ user: User }>('/auth/join', 'POST', { token, password, ...(link.data?.kind === 'setup' ? { username } : {}) }),
    onSuccess: ({ user }) => { go('/', { replace: true }); switchUser(user); },
  });
  if (link.isPending) return <div className="page"><Loading>Checking the link…</Loading></div>;
  if (link.isError) return <div className="page"><h1>This link does not work</h1><p>{link.error.message}</p><p><Link href="/">Go to sign in</Link></p></div>;
  const setup = link.data.kind === 'setup';
  const submit = (e: FormEvent) => { e.preventDefault(); join.mutate(); };
  return (
    <form className="page narrow account-form" onSubmit={submit}>
      <h1>{setup ? 'Create the admin account' : `Choose a password for ${link.data.username}`}</h1>
      {setup
        ? <label className="field"><span>Username</span>
            <input name="username" value={username} autoComplete="username" autoCapitalize="none" spellCheck={false} required onChange={(e) => setUsername(e.target.value)} />
          </label>
        : <input className="visually-hidden" name="username" value={link.data.username ?? ''} autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" />}
      <Password label="Password, at least 10 characters" name="password" value={password} onChange={setPassword} autoComplete="new-password" />
      {join.isError && <p className="field-error" role="alert">{join.error.message}</p>}
      <div className="form-actions"><button className="button primary" disabled={join.isPending}>{setup ? 'Create account' : 'Save password'}</button></div>
    </form>
  );
}
