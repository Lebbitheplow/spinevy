import { expect, it } from 'vitest';
import { Gate, Throttle } from '../src/server/accounts/throttle.ts';

it('takes back an attempt that turned out fine', () => {
  const throttle = new Throttle(2, 60_000);
  throttle.fail('a'); throttle.fail('a');
  expect(throttle.blocked('a')).toBe(true);
  throttle.forgive('a');
  expect(throttle.blocked('a')).toBe(false);
  throttle.forgive('a'); throttle.forgive('a');
  throttle.fail('a');
  expect(throttle.blocked('a')).toBe(false);
});

it('runs a few slow jobs at once, queues some and turns the rest away', async () => {
  const gate = new Gate(2, 1, () => new Error('busy'));
  const release: (() => void)[] = [];
  let running = 0;
  let most = 0;
  const job = () => gate.run(async () => {
    most = Math.max(most, ++running);
    await new Promise<void>((done) => { release.push(done); });
    running--;
    return 'done';
  });
  const jobs = [job(), job(), job()];
  await expect(job()).rejects.toThrow('busy');
  while (release.length || running) { release.shift()?.(); await new Promise((r) => setTimeout(r)); }
  expect(await Promise.all(jobs)).toEqual(['done', 'done', 'done']);
  expect(most).toBe(2);
  // Every place was given back.
  const again = [job(), job()];
  await new Promise((r) => setTimeout(r));
  expect(release).toHaveLength(2);
  release.splice(0).forEach((done) => done());
  expect(await Promise.all(again)).toEqual(['done', 'done']);
});
