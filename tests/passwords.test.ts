import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/server/accounts/passwords.ts';

it('accepts only the right password and salts every hash', async () => {
  const [a, b] = await Promise.all([hashPassword('correct horse'), hashPassword('correct horse')]);
  expect(a).not.toBe(b);
  expect(await Promise.all([verifyPassword('correct horse', a), verifyPassword('correct horsf', a), verifyPassword('x', 'none')]))
    .toEqual([true, false, false]);
});
