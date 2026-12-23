import type { Person, User } from '../../shared/types.ts';
import { limitKey } from './address.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { INVITED, type AccountRepository, type Link } from './repository.ts';
import { Gate, Throttle } from './throttle.ts';

const DAY = 86_400_000;
export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
const QUARTER_HOUR = 15 * 60_000;

/** A refusal whose message is safe and useful to show. */
export class AccountError extends Error {
  readonly status: 400 | 401 | 403 | 429;
  constructor(message: string, status: 400 | 401 | 403 | 429 = 400) { super(message); this.status = status; }
}
const DEAD_LINK = 'This link has expired or was already used. Ask whoever runs this library for a new one. If that is you, restart Spinevy for a new setup link, or run "npm run reset-admin" for a new password.';
const TAKEN = 'That username is taken. Pick another.';
const WAIT = 'Too many attempts. Wait 15 minutes and try again.';

/** Keeps whatever a stranger typed from forging or flooding a line of the log. */
const shown = (text: string): string => text.replace(/[^\w.:@-]/g, '?').slice(0, 64);

export class AccountService {
  readonly #repo: AccountRepository;
  readonly #now: () => Date;
  /** Sign-ins, refusals and account changes, for whoever reads the server log after something odd. */
  readonly #log: (line: string) => void;
  readonly #perPerson: Throttle;
  readonly #perAddress: Throttle;
  readonly #hashing = new Gate(2, 30, () => new AccountError('Spinevy is busy. Try again in a moment.', 429));
  /** Checked when a username does not exist, so the answer takes as long as a wrong password. */
  readonly #decoy = hashPassword('no such account');

  constructor(repo: AccountRepository, now = () => new Date(), log: (line: string) => void = () => {}) {
    this.#repo = repo; this.#now = now; this.#log = log;
    this.#perPerson = new Throttle(8, QUARTER_HOUR, now);
    this.#perAddress = new Throttle(40, QUARTER_HOUR, now);
  }

  async signIn(username: string, password: string, address: string): Promise<{ user: User; token: string }> {
    const from = limitKey(address);
    // Keyed by address too, so a stranger cannot lock you out by guessing at your name.
    const person = `${from} ${username}`;
    const who = `${shown(username)} from ${shown(address)}`;
    if (this.#perPerson.blocked(person) || this.#perAddress.blocked(from)) {
      this.#log(`sign-in refused, too many attempts: ${who}`);
      throw new AccountError(WAIT, 429);
    }
    const found = this.#repo.credentials(username);
    // Counted before the slow check, so parallel guesses cannot slip past the limit.
    this.#perPerson.fail(person);
    this.#perAddress.fail(from);
    const hash = found?.hash ?? await this.#decoy;
    const correct = await this.#hashing.run(() => verifyPassword(password, hash));
    if (!found || !correct) {
      this.#log(`sign-in failed: ${who}`);
      throw new AccountError('That username and password do not match.', 401);
    }
    if (found.disabled) {
      this.#log(`sign-in refused, account is turned off: ${who}`);
      throw new AccountError('This account is turned off.', 403);
    }
    // A good sign-in must not count against this person, or against anyone sharing their address.
    this.#perPerson.clear(person);
    this.#perAddress.forgive(from);
    this.#log(`signed in: ${who}`);
    return { user: found.user, token: this.#start(found.user) };
  }

  session(token: string): { user: User; renewed: boolean } | null {
    const session = this.#repo.session(token, this.#now());
    if (!session) return null;
    const left = session.expires.getTime() - this.#now().getTime();
    const renewed = left < (SESSION_DAYS - 1) * DAY;
    if (renewed) this.#repo.extendSession(token, this.#expiry());
    return { user: session.user, renewed };
  }

  signOut(token: string): void { this.#repo.endSession(token); }

  link(token: string): Link {
    const link = this.#repo.link(token, this.#now());
    if (!link) throw new AccountError(DEAD_LINK);
    return link;
  }

  /** Follows a setup, invitation or reset link through to a signed-in session. */
  async accept(token: string, username: string, password: string): Promise<{ user: User; token: string }> {
    const link = this.link(token);
    const reset = link.kind === 'reset';
    const hash = await this.#hash(password, reset ? link.username ?? '' : username);
    const user = reset
      ? this.#repo.resetFromLink(token, hash, this.#now())
      : this.#repo.createAdmin(token, username, hash, this.#now());
    if (!user) throw new AccountError(DEAD_LINK);
    this.#log(`${reset ? 'password chosen from a link' : 'admin account created'}: ${user.username}`);
    return { user, token: this.#start(user) };
  }

  async changePassword(user: User, current: string, next: string, address: string): Promise<string> {
    const key = `change ${limitKey(address)} ${user.id}`;
    if (this.#perPerson.blocked(key)) throw new AccountError(WAIT, 429);
    this.#perPerson.fail(key);
    const found = this.#repo.credentials(user.username);
    if (!found || !(await this.#hashing.run(() => verifyPassword(current, found.hash)))) {
      this.#log(`password change refused, wrong current password: ${user.username} from ${shown(address)}`);
      throw new AccountError('Your current password is not right.');
    }
    this.#perPerson.clear(key);
    if (next.normalize('NFKC') === current.normalize('NFKC')) throw new AccountError('Pick a password you have not been using.');
    this.#repo.setPassword(user.id, await this.#hash(next, user.username), false);
    this.#log(`password changed: ${user.username}`);
    return this.#start(user);
  }

  people(): Person[] { return this.#repo.people(); }

  /** Makes an account with no password and a link for the person to choose one, so nobody else ever knows it. */
  invite(username: string): { user: User; token: string } {
    const user = this.#repo.createMember(username, INVITED, this.#now(), false);
    if (user === 'taken') throw new AccountError(TAKEN);
    this.#log(`invited: ${user.username}`);
    return { user, token: this.#memberLink(user) };
  }

  /** A fresh link for someone whose invitation ran out or went missing. The one before it stops working. */
  inviteAgain(userId: string): string {
    const user = this.#member(userId);
    this.#log(`new link made for: ${user.username}`);
    return this.#memberLink(user);
  }

  /** The admin picks a new password for someone who forgot theirs; it lasts until they sign in. */
  async setPassword(userId: string, password: string): Promise<void> {
    const { username } = this.#member(userId);
    this.#repo.setPassword(userId, await this.#hash(password, username), true);
    this.#log(`password set by the admin: ${username}`);
  }

  setDisabled(userId: string, disabled: boolean): void {
    const { id, username } = this.#member(userId);
    this.#repo.setDisabled(id, disabled);
    this.#log(`account turned ${disabled ? 'off' : 'on'}: ${username}`);
  }

  removePerson(userId: string): void {
    const { username } = this.#member(userId);
    if (!this.#repo.removeUnused(userId)) throw new AccountError('This person has a library. Turn the account off instead.');
    this.#log(`account deleted: ${username}`);
  }

  /** For the server console only. A setup link while there is no admin yet, otherwise nothing. */
  setupLink(): string | null {
    return this.#repo.admin() ? null : this.#repo.createLink('setup', null, this.#now(), new Date(this.#now().getTime() + 7 * DAY));
  }

  /** For the server console only. */
  adminResetLink(): { username: string; token: string } | null {
    const admin = this.#repo.admin();
    return admin && { username: admin.username, token: this.#repo.createLink('reset', admin.id, this.#now(), new Date(this.#now().getTime() + DAY)) };
  }

  /** The admin's own account is managed from their account page, never through the people list. */
  #member(userId: string): User {
    const user = this.#repo.find(userId);
    if (!user) throw new AccountError('No such person.');
    if (user.role === 'admin') throw new AccountError('Change the admin account from your own account page.');
    return user;
  }

  #memberLink(user: User): string {
    return this.#repo.createLink('reset', user.id, this.#now(), new Date(this.#now().getTime() + INVITE_DAYS * DAY));
  }

  /** Hashes a new password, after turning away one built on the person's own username. */
  #hash(password: string, username: string): Promise<string> {
    if (username.length >= 4 && password.toLowerCase().includes(username)) {
      throw new AccountError('Pick a password that does not contain the username.');
    }
    return this.#hashing.run(() => hashPassword(password));
  }

  #expiry(): Date { return new Date(this.#now().getTime() + SESSION_DAYS * DAY); }
  #start(user: User): string { return this.#repo.startSession(user.id, this.#now(), this.#expiry()); }
}
