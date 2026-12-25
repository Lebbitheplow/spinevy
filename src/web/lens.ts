/** What a phone says its camera can do. The DOM types leave out focus and zoom. */
export type Abilities = { focusMode?: string[]; zoom?: { min: number; max: number } };
export type Media = Pick<MediaDevices, 'getUserMedia' | 'enumerateDevices'>;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const release = (stream: MediaStream) => stream.getTracks().forEach((t) => t.stop());
const trackOf = (stream: MediaStream) => stream.getVideoTracks()[0]!;
const focuses = (can: Abilities) => !!can.focusMode?.includes('continuous');
const errorName = (error: unknown) => (error instanceof Error ? error.name : '');

/** Opens one lens, or whichever rear one the browser picks. */
export async function openLens(media: Media, id?: string): Promise<MediaStream> {
  // Full HD, so a barcode held far enough away to be in focus still has enough detail to read.
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const video = id ? { deviceId: { exact: id }, ...size } : { facingMode: 'environment', ...size };
  try {
    return await media.getUserMedia({ video });
  } catch (error) {
    // Android needs a moment to let go of the lens that was open before.
    if (errorName(error) !== 'NotReadableError') throw error;
    await pause(400);
    return media.getUserMedia({ video });
  }
}

/** Android can report these slightly after the picture starts, so an empty answer is asked for again. */
export async function abilitiesOf(track: MediaStreamTrack, wait = 100): Promise<Abilities> {
  let can: Abilities = {};
  for (let i = 0; i < 6 && track.getCapabilities; i++) {
    can = track.getCapabilities() as Abilities;
    if (can.focusMode || can.zoom) break;
    await pause(wait);
  }
  return can;
}

/** The rear lenses of an Android phone, main one first. Chrome labels them "camera2 0, facing back". */
export async function rearLenses(media: Media): Promise<string[]> {
  const number = (d: MediaDeviceInfo) => Number(/\d+(?=,)/.exec(d.label)?.[0] ?? 99);
  return (await media.enumerateDevices())
    .filter((d) => d.kind === 'videoinput' && /facing back/i.test(d.label))
    .sort((a, b) => number(a) - number(b)).map((d) => d.deviceId);
}

export type Opened = { stream: MediaStream; can: Abilities; lenses: string[]; id: string | undefined };

/**
 * Opens a rear lens that can focus. Phones with several often hand over the wide one, which on many models has
 * no autofocus: the picture looks fine, but a barcode held up to it is always too soft to read.
 */
export async function openSharpLens(media: Media, wanted: string | undefined, stopped: () => boolean, wait?: number): Promise<Opened> {
  let id = wanted;
  let stream = await openLens(media, id).catch((error: unknown) => {
    // Browsers hand out new lens ids now and then, so a remembered one may be gone.
    if (!id || errorName(error) !== 'OverconstrainedError') throw error;
    id = undefined;
    return openLens(media);
  });
  let can = await abilitiesOf(trackOf(stream), wait);
  const lenses = await rearLenses(media).catch(() => []);
  if (id || focuses(can) || stopped()) return { stream, can, lenses, id };

  const first = trackOf(stream).getSettings().deviceId;
  for (const other of lenses.filter((l) => l !== first)) {
    // Most phones can only have one lens open at a time.
    release(stream);
    const next = await openLens(media, other).catch(() => null);
    if (!next) continue;
    stream = next;
    can = await abilitiesOf(trackOf(stream), wait);
    if (focuses(can) || stopped()) return { stream, can, lenses, id: other };
  }
  if (trackOf(stream).readyState === 'ended' || trackOf(stream).getSettings().deviceId !== first) {
    release(stream);
    stream = await openLens(media, first);
    can = await abilitiesOf(trackOf(stream), wait);
  }
  return { stream, can, lenses, id: undefined };
}

/** Keeps the lens focusing and, if asked, magnifies so the book can be held further away. Says whether it magnified. */
export async function adjust(track: MediaStreamTrack, can: Abilities, magnify: boolean): Promise<boolean> {
  // Each call replaces the last one's settings, so focus and zoom always go together.
  const settings: Record<string, unknown> = {};
  if (focuses(can)) settings.focusMode = 'continuous';
  const zoom = magnify && can.zoom && can.zoom.max > 1 ? Math.max(can.zoom.min, Math.min(2, can.zoom.max)) : 0;
  if (zoom) settings.zoom = zoom;
  if (!Object.keys(settings).length) return false;
  try {
    await track.applyConstraints({ advanced: [settings as MediaTrackConstraintSet] });
    return zoom > 0;
  } catch { return false; }
}
