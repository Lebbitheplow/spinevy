const SUFFIX = /^(jr|sr|ii|iii|iv|phd|md)\.?$/i;
const PARTICLE = /^(de|del|della|di|du|la|le|van|von|der|den|ten|ter|st\.?)$/i;

/** "Ursula K. Le Guin" -> "le guin, ursula k." so authors sort the way a shelf does. */
export function sortName(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean.includes(',')) return clean.toLowerCase();
  const words = clean.split(' ');
  if (words.length < 2) return clean.toLowerCase();
  let end = words.length;
  while (end > 2 && SUFFIX.test(words[end - 1]!)) end--;
  let start = end - 1;
  while (start > 1 && PARTICLE.test(words[start - 1]!)) start--;
  const last = words.slice(start, end).join(' ');
  return `${last}, ${[...words.slice(0, start), ...words.slice(end)].join(' ')}`.toLowerCase();
}

/** Drops a leading article and quote marks so "The Shining" files under S. */
export function sortTitle(title: string): string {
  return title.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, '').replace(/^(the|a|an)\s+(?=\S)/, '');
}
