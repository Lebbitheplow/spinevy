import { CONDITION_LABELS, type Item } from '../../shared/types.ts';

const HEAD = ['Status', 'Title', 'Author', 'ISBN', 'Condition', 'Paid', 'Typical asking price', 'Sold for', 'Pay up to', 'Location', 'Notes', 'Added'];
const dollars = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));

function cell(value: string): string {
  // A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(items: Item[]): string {
  const rows = items.map((i) => [
    i.status, i.title, i.authorName, i.isbn13 ?? '', i.condition ? CONDITION_LABELS[i.condition] : '',
    dollars(i.paidCents), dollars(i.valueCents), dollars(i.soldCents), dollars(i.targetCents),
    i.location, i.notes, i.addedAt.slice(0, 10),
  ]);
  return `${[HEAD, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
