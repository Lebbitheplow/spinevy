import { expect, it, vi } from 'vitest';
import { adjust, openSharpLens, type Abilities, type Media } from '../src/web/lens.ts';

const SHARP: Abilities = { focusMode: ['manual', 'continuous'], zoom: { min: 1, max: 8 } };
const FIXED: Abilities = { focusMode: ['manual'] };

/** A phone whose browser hands over the lens named first, and which can hold only one open at a time. */
function phone(byDefault: string, lenses: Record<string, Abilities>, label = (id: string) => `camera2 ${id}, facing back`) {
  let open = 0;
  const asked: string[] = [];
  const media = {
    enumerateDevices: async () => Object.keys(lenses).map((id) => ({ kind: 'videoinput', deviceId: id, label: label(id) })),
    getUserMedia: async ({ video }: { video: { deviceId?: { exact: string } } }) => {
      const id = video.deviceId?.exact ?? byDefault;
      asked.push(id);
      if (!lenses[id]) throw Object.assign(new Error(), { name: 'OverconstrainedError' });
      if (open) throw Object.assign(new Error(), { name: 'NotReadableError' });
      open++;
      const track = {
        readyState: 'live', getCapabilities: () => lenses[id], getSettings: () => ({ deviceId: id }),
        stop() { if (track.readyState === 'live') { track.readyState = 'ended'; open--; } },
      };
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
  } as unknown as Media;
  return { media, asked, open: () => open };
}
const never = () => false;

it('keeps the lens the browser picked when it can focus', async () => {
  const { media, asked } = phone('0', { 0: SHARP, 2: SHARP });
  expect((await openSharpLens(media, undefined, never, 0)).id).toBeUndefined();
  expect(asked).toEqual(['0']);
});
it('leaves a wide lens without autofocus for the main one', async () => {
  const { media, open } = phone('2', { 3: FIXED, 2: FIXED, 0: SHARP });
  const opened = await openSharpLens(media, undefined, never, 0);
  expect(opened.id).toBe('0');
  expect(opened.lenses).toEqual(['0', '2', '3']);
  expect(open()).toBe(1);
});
it('goes back to the first lens when none can focus', async () => {
  const { media, asked, open } = phone('2', { 0: FIXED, 2: FIXED });
  const opened = await openSharpLens(media, undefined, never, 0);
  expect(opened.stream.getVideoTracks()[0]!.getSettings().deviceId).toBe('2');
  expect(asked).toEqual(['2', '0', '2']);
  expect(open()).toBe(1);
});
it('does not hunt through lenses on phones that name them differently', async () => {
  const { media, asked } = phone('a', { a: {}, b: {} }, () => 'Back Camera');
  await openSharpLens(media, undefined, never, 0);
  expect(asked).toEqual(['a']);
});
it('uses the remembered lens, and copes when it is gone', async () => {
  expect((await openSharpLens(phone('0', { 0: SHARP, 2: FIXED }).media, '2', never, 0)).id).toBe('2');
  expect((await openSharpLens(phone('0', { 0: SHARP }).media, 'old', never, 0)).id).toBeUndefined();
});

it('sets focus and zoom together, within what the lens allows', async () => {
  const applyConstraints = vi.fn(async () => {});
  const track = { applyConstraints } as unknown as MediaStreamTrack;
  expect(await adjust(track, SHARP, true)).toBe(true);
  expect(applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ focusMode: 'continuous', zoom: 2 }] });
  expect(await adjust(track, { zoom: { min: 1, max: 1.5 } }, true)).toBe(true);
  expect(applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1.5 }] });
  expect(await adjust(track, SHARP, false)).toBe(false);
  expect(applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ focusMode: 'continuous' }] });
  expect(await adjust(track, {}, true)).toBe(false);
  expect(applyConstraints).toHaveBeenCalledTimes(3);
});
