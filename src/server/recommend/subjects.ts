/** Says nothing about taste: shelving notes, school levels, prizes, and words that fit every novel. */
const NOISE = new RegExp(`^(${[
  'fiction', 'general', 'literature', 'literary', 'literary fiction', 'books?', 'novels?', 'stories', 'classics?', 'roman', 'romans', 'modern',
  'classic literature', 'textbooks?', 'contemporary', 'popular literature', 'fiction in english', 'nouvelles', 'large type.*', 'accessible.*', 'protected daisy', 'in library',
  'reading level.*', 'open library.*', 'long now.*', 'juvenile.*', 'children s.*', 'translations.*', 'history and criticism', 'audiobooks?', 'staff picks',
  'open syllabus project', 'adaptations', 'film.*', 'drama', 'criticism.*', 'specimens', 'short stories',
  '(american|english|british|spanish|german|french|russian|canadian|irish)( and .*)? (fiction|literature|language|drama).*',
  '.*(bestseller|reviewed|award|winner|fictional works by).*',
].join('|')})$`);

/** The same shelf under different names, so a book is not called alike twice over for one reason. */
const SAME: [RegExp, string][] = [
  [/^horror (fiction|tales|stories)$/, 'horror'], [/^thrillers?( fiction)?$/, 'thrillers'], [/^(suspense) fiction$/, 'suspense'],
  [/^dystopian?( fiction)?$/, 'dystopias'], [/^fantasy fiction$/, 'fantasy'], [/^(american|english|british) science fiction$/, 'science fiction'], [/^sci fi$/, 'science fiction'],
  [/^(political|psychological|historical|domestic)$/, '$1 fiction'], [/^(mystery fiction|detective and mystery stories|mysteries)$/, 'mystery'], [/^(love stories|romance fiction)$/, 'romance'],
  [/^westerns$/, 'western stories'], [/^(cookery|cookbooks)$/, 'cooking'],
];

/** Broad shelves people really do browse by. They make better searches than a stray one-off tag. */
const GENRES = new Set(['science fiction', 'fantasy', 'fantasy fiction', 'horror', 'horror fiction', 'horror tales', 'mystery', 'thrillers', 'suspense', 'romance',
  'historical fiction', 'dystopias', 'dystopian', 'detective and mystery stories', 'mystery fiction', 'war stories', 'adventure', 'humor', 'biography', 'autobiography',
  'history', 'philosophy', 'psychology', 'poetry', 'cooking', 'cookery', 'travel', 'art', 'nature', 'politics', 'western stories', 'westerns', 'graphic novels', 'magic', 'ghost stories',
  'spy stories', 'fairy tales', 'mythology', 'science', 'business', 'gothic', 'coming of age', 'space opera', 'time travel', 'vampires', 'crime', 'true crime', 'religion', 'music', 'sports',
  'psychological fiction', 'political fiction', 'satire', 'domestic fiction', 'love stories', 'sea stories', 'epic fantasy', 'memoir', 'essays', 'economics', 'gardening']);
export const isGenre = (subject: string) => GENRES.has(subject);

/** Open Library subjects are typed in by volunteers. This leaves short, comparable ones, and at most forty. */
export function cleanSubjects(raw: string[]): string[] {
  const kept = new Set<string>();
  for (const entry of raw) {
    const text = entry.toLowerCase().trim();
    const series = /^(?:series|franchise):(.{2,60})$/.exec(text);
    if (series) { kept.add(`series:${series[1]!.replace(/[_\s]+/g, ' ').trim()}`); continue; }
    const tag = /^genre:(.+)$/.exec(text)?.[1] ?? text;
    // Everything else with a colon is a machine tag, such as nyt:hardcover-fiction=2011-09-04.
    if (tag.includes(':') || tag.includes('=')) continue;
    // "Fiction, science fiction, general" and "FICTION / Horror" both name one shelf among filler.
    for (const part of tag.split(/\s*(?:,|\/|--)\s*/)) {
      const subject = part.replace(/['’.-]/g, ' ').replace(/[_\s]+/g, ' ').trim();
      if (subject.length < 3 || subject.length > 40 || !/^[a-z][a-z0-9 ()&-]*$/.test(subject) || NOISE.test(subject)) continue;
      const same = SAME.find(([pattern]) => pattern.test(subject));
      kept.add(same ? subject.replace(...same) : subject);
    }
  }
  return [...kept].slice(0, 40);
}
