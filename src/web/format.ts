const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const money = (cents: number | null | undefined): string => (cents == null ? '–' : exact.format(cents / 100));
export const roundMoney = (cents: number): string => whole.format(cents / 100);

/** "" -> null, "$4.50" -> 450, nonsense -> undefined */
export function parseMoney(input: string): number | null | undefined {
  const clean = input.replace(/[$,\s]/g, '');
  if (!clean) return null;
  return /^\d{1,6}(\.\d{0,2})?$|^\.\d{1,2}$/.test(clean) ? Math.round(Number(clean) * 100) : undefined;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function ago(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${plural(Math.round(minutes / 60), 'hour')} ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "2026-12-22" -> "Dec 22, 2026". Days are plain dates, so the reader's time zone must not shift them. */
export const dayName = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Same book, same cloth colour, every time. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const capital = (text: string | null) => text && text[0]!.toUpperCase() + text.slice(1);
