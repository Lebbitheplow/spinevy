import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { User } from '../../shared/types.ts';
import { body, type Env } from '../request.ts';
import { AccountError, SESSION_DAYS, type AccountService } from './service.ts';

export interface AuthOptions { publicUrl: string | null; clientAddress: (c: Context) => string; demoUser: User | null }

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{1,31}$/,
  'Use 2 to 32 letters, numbers, dots, dashes or underscores.');
const newPassword = z.string().min(10, 'Use at least 10 characters.').max(200, 'Use 200 characters or fewer.');
const anyPassword = z.string().max(200);
const token = z.string().regex(/^[\w-]{43}$/, 'This link is not complete. Copy all of it.');

export function accounts(service: AccountService, options: AuthOptions) {
  const secure = (c: Context) => new URL(options.publicUrl ?? c.req.url).protocol === 'https:';
  // The __Host- prefix makes browsers refuse a copy planted by another subdomain.
  const name = (c: Context) => (secure(c) ? '__Host-spinevy' : 'spinevy');
  const remember = (c: Context, value: string) => setCookie(c, name(c), value, {
    // Strict costs nothing here: pages load without the cookie and only the app's own requests need it.
    httpOnly: true, secure: secure(c), sameSite: 'Strict', path: '/', maxAge: SESSION_DAYS * 86_400,
  });
  const forget = (c: Context) => deleteCookie(c, name(c), { path: '/', secure: secure(c) });

  const current = (c: Context): User | null => {
    if (options.demoUser) return options.demoUser;
    const value = getCookie(c, name(c));
    const session = value ? service.session(value) : null;
    if (session?.renewed) remember(c, value!);
    return session?.user ?? null;
  };

  const requireUser: MiddlewareHandler<Env> = async (c, next) => {
    const user = current(c);
    if (!user) throw new AccountError('Sign in to continue.', 401);
    c.set('user', user);
    await next();
  };
  /** Someone signed in on a password the admin picked can do nothing until they have replaced it. */
  const requireOwnPassword: MiddlewareHandler<Env> = async (c, next) => {
    if (c.get('user').mustChangePassword) throw new AccountError('Choose your own password to continue.', 403);
    await next();
  };
  const requireAdmin: MiddlewareHandler<Env> = async (c, next) => {
    if (c.get('user').role !== 'admin') throw new AccountError('Only the admin can do that.', 403);
    await next();
  };

  /** Reachable without signing in. */
  const open = new Hono<Env>();
  open.get('/me', (c) => c.json({ user: current(c) }));
  open.post('/login', async (c) => {
    const input = await body(c, z.strictObject({ username: z.string().trim().toLowerCase().max(200), password: anyPassword }));
    const result = await service.signIn(input.username, input.password, options.clientAddress(c));
    remember(c, result.token);
    return c.json({ user: result.user });
  });
  open.post('/logout', (c) => {
    const value = getCookie(c, name(c));
    if (value) service.signOut(value);
    forget(c);
    return c.json({ ok: true });
  });
  open.post('/link', async (c) => {
    const { kind, username: who } = service.link((await body(c, z.strictObject({ token }))).token);
    return c.json({ kind, username: who });
  });
  open.post('/join', async (c) => {
    const { token: link } = await body(c, z.object({ token }));
    // A reset keeps its username, so only setup has to choose one.
    const input = await body(c, service.link(link).kind === 'reset'
      ? z.object({ password: newPassword, username: z.string().default('') })
      : z.object({ password: newPassword, username }));
    const result = await service.accept(link, input.username, input.password);
    remember(c, result.token);
    return c.json({ user: result.user });
  });

  const people = new Hono<Env>();
  people.use(requireAdmin);
  people.get('/', (c) => c.json(service.people()));
  people.post('/', async (c) => {
    const input = await body(c, z.strictObject({ username }));
    return c.json(service.invite(input.username), 201);
  });
  people.post('/:id/link', (c) => c.json({ token: service.inviteAgain(c.req.param('id')) }));
  people.post('/:id/password', async (c) => {
    const input = await body(c, z.strictObject({ password: newPassword }));
    await service.setPassword(c.req.param('id'), input.password);
    return c.json({ ok: true });
  });
  people.delete('/:id', (c) => {
    service.removePerson(c.req.param('id'));
    return c.json({ ok: true });
  });
  people.patch('/:id', async (c) => {
    const { disabled } = await body(c, z.strictObject({ disabled: z.boolean() }));
    service.setDisabled(c.req.param('id'), disabled);
    return c.json({ ok: true });
  });

  const password: MiddlewareHandler<Env> = async (c) => {
    const input = await body(c, z.strictObject({ current: anyPassword, next: newPassword }));
    remember(c, await service.changePassword(c.get('user'), input.current, input.next, options.clientAddress(c)));
    return c.json({ ok: true });
  };
  return { open, people, password, requireUser, requireOwnPassword };
}
