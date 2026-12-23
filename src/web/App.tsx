import { Suspense, useEffect } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import type { User } from '../shared/types.ts';
import { useStatus } from './api.ts';
import { Icon } from './components/Icons.tsx';
import { Lamp } from './components/Lamp.tsx';
import { Toast } from './components/Toast.tsx';
import { Wordmark } from './components/Wordmark.tsx';
import { useOnline } from './install.ts';
import { lazyPage } from './lazyPage.tsx';
import { Scan } from './pages/Scan.tsx';
import { Join, SignIn } from './pages/SignIn.tsx';
import { useMe } from './session.ts';
import { useScrollMemory } from './transitions.ts';
import { useHandheldScanner } from './useHandheldScanner.ts';

const Book = lazyPage(() => import('./pages/Book.tsx'));
const Library = lazyPage(() => import('./pages/Library.tsx'));
const Discover = lazyPage(() => import('./pages/Discover.tsx'));
const Authors = lazyPage(() => import('./pages/Authors.tsx'));
const Author = lazyPage(() => import('./pages/Author.tsx'));
const Account = lazyPage(() => import('./pages/Account.tsx'));
const OwnPassword = lazyPage<{ user: User }>(() => import('./pages/Account.tsx').then((m) => ({ default: m.OwnPassword })));
const Find = lazyPage(() => import('./pages/Find.tsx'));
const Title = lazyPage(() => import('./pages/Title.tsx'));

const NAV = [
  { href: '/', label: 'Scan', icon: 'scan', match: /^\/($|book)/ },
  { href: '/find', label: 'Search', icon: 'search', match: /^\/(find|title)/ },
  { href: '/library', label: 'Library', icon: 'library', match: /^\/library/ },
  { href: '/discover', label: 'For you', icon: 'you', match: /^\/discover/ },
  { href: '/authors', label: 'Authors', icon: 'authors', match: /^\/authors/ },
] as const;

/** All the other pages come to a few kilobytes. Having them ready is what makes every move between them instant. */
function usePreloadedPages() {
  useEffect(() => {
    const load = () => [Book, Library, Discover, Find, Title, Authors, Author, Account].forEach((page) => page.preload());
    if (!window.requestIdleCallback) { const timer = setTimeout(load, 1200); return () => clearTimeout(timer); }
    const id = window.requestIdleCallback(load, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }, []);
}

const OfflineBar = () => (useOnline() ? null : <p className="demo-bar" role="status">You are offline. This is what was last seen; the rest comes back with the connection.</p>);

/** Nothing from the library loads until someone is signed in; the address stays put, so signing in lands there. */
export function App() {
  const [path] = useLocation();
  const me = useMe();
  const user = path === '/join' ? null : me.data?.user;
  if (user && !user.mustChangePassword) return <SignedIn user={user} />;
  return (
    <>
      <header className="top"><Wordmark /><Lamp /></header>
      <OfflineBar />
      <main>
        {path === '/join' ? <Join />
          : user ? <Suspense fallback={null}><OwnPassword user={user} /></Suspense>
          : me.isError ? <p className="problem page">{me.error.message}</p> : me.isSuccess && <SignIn />}
      </main>
      <Toast />
    </>
  );
}

function SignedIn({ user }: { user: User }) {
  const [path, go] = useLocation();
  const status = useStatus();
  useHandheldScanner(go);
  useScrollMemory(path);
  usePreloadedPages();
  return (
    <>
      <header className="top">
        <Wordmark />
        <nav aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.match.test(path) ? 'page' : undefined}><Icon name={n.icon} /><span>{n.label}</span></Link>
          ))}
        </nav>
        {status.data && !status.data.demo && (
          <Link href="/account" className="me" aria-label={`Account, ${user.username}`} aria-current={path === '/account' ? 'page' : undefined}>{user.username[0]!.toUpperCase()}</Link>
        )}
        <Lamp />
      </header>
      <OfflineBar />
      {status.data?.demo && <p className="demo-bar">Demo: every price here is invented. Your real library is separate.</p>}
      <main>
        <Suspense fallback={null}>
          <Switch>
            <Route path="/"><Scan /></Route>
            <Route path="/book/:isbn">{({ isbn }) => <Book key={isbn} isbn={isbn} />}</Route>
            <Route path="/find"><Find /></Route>
            <Route path="/title/:key">{({ key }) => <Title key={key} id={key} />}</Route>
            <Route path="/library"><Library /></Route>
            <Route path="/discover"><Discover /></Route>
            <Route path="/account"><Account user={user} /></Route>
            <Route path="/authors"><Authors /></Route>
            <Route path="/authors/:key">{({ key }) => <Author key={key} id={key} />}</Route>
            <Route><p className="page empty">There is nothing at this address. <Link href="/">Go to Scan</Link></p></Route>
          </Switch>
        </Suspense>
      </main>
      <Toast />
    </>
  );
}
