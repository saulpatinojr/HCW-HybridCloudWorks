/**
 * vault-inventory.mjs: which category each generated note in the vault is
 * suggested for (#2476, Part B, step one). Nothing here reads or writes a
 * file; inventory-vault.mjs does that.
 *
 * Every category is a suggestion for the owner to approve. The rules only use
 * what a note says about itself: its length, its properties, its title and
 * whether another note is a copy of it. They are in RULES, in order, and the
 * first one that fits decides.
 */
import { parseNote } from '../ideas/idea-front-matter.mjs';
import { opensWithRawData } from '../../obsidian-plugin/src/vault-convention.js';
import { isPrivateFolder, isPrivateText } from './private-notes.mjs';

export const INVENTORY_VERSION = 1;

/** Words of its own at or below which a note is a stub: a line that points back at the site. */
export const STUB_WORDS = 60;

/** The categories, in the order the report lists them. */
export const CATEGORIES = Object.freeze({
  rewrite: 'Rewrite: a full note that is a candidate for your own voice',
  merge: 'Merge: a copy of another note',
  'reference-only': 'Reference only: keep it to read, do not rewrite it',
  retire: 'Retire: a stub. The file stays where it is',
  'voice-sample': 'Voice sample: your own social posts',
});

export const REASONS = Object.freeze({
  'your-post': 'A social post, which you wrote yourself.',
  stub: `It has ${STUB_WORDS} words or fewer of its own.`,
  data: 'It holds stored data, not text.',
  recording: 'It comes from a recording or a transcript.',
  'same-item': 'Another note is a copy of the same item on the site.',
  'same-title': 'Another note has the same title.',
  published: 'It is on the site already.',
  imported: 'It was brought in from a news feed and nobody has worked on it.',
  news: 'Its title reads like dated news.',
  full: 'A full note that nothing above fits.',
});

const RAW_TEXT = 'stored as structured data and has not been cleaned';
/** Lines the site's copy adds around the text: headings, where it came from, and its own remarks in italics. */
const ADDED_LINE = /^\s*(?:#|Source: |_The source (?:is longer|text is stored))/;
const NEWS_TITLE =
  /\b(?:announc\w+|generally available|general availability|now available|public preview|private preview|in preview|what'?s new|release notes|released|retir\w+|weekly|this week|roundup|recap|(?:january|february|march|april|june|july|august|september|october|november|december) 20\d\d)\b/i;
const IMPORTED = ['new', 'ingested', 'inspected'];

const valueOf = (fields, key) => fields?.get(key)?.value || '';
const wordsIn = (text) => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu)?.length || 0;

/**
 * What the inventory keeps of one note. Its text is read here and goes no
 * further. A note that is private, or that could not be read and so could not
 * be checked, is only `{ leftOut }`: nothing here holds its title or its path.
 *
 * @param {string} path the path inside the vault, with forward slashes
 * @param {string|null} text the file, or null when it could not be read
 */
export function describeNote(path, text) {
  if (isPrivateFolder(path)) return { leftOut: 'private' };
  if (text === null) return { leftOut: 'unread' };
  if (isPrivateText(text)) return { leftOut: 'private' };
  const name = path.split('/').at(-1).replace(/\.md$/i, '');
  const { fields, body } = parseNote(text);
  const own = body.split('\n').filter((line) => !ADDED_LINE.test(line)).join('\n');
  return {
    path,
    title: valueOf(fields, 'title') || name,
    id: valueOf(fields, 'hcw_id') || null,
    words: wordsIn(own),
    label: valueOf(fields, 'hcw_source_label'),
    status: valueOf(fields, 'hcw_status'),
    raw: body.includes(RAW_TEXT) || opensWithRawData(body),
  };
}

const titleKey = (title) => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The note a set of copies is kept as: a draft first, then the newer folder, then the longest, then by path. */
const rankOf = (note) => ['Drafts/', 'HCW/Notes/', 'Reference/'].findIndex((folder) => note.path.startsWith(folder)) + 1 || 9;
const better = (a, b) => rankOf(a) - rankOf(b) || b.words - a.words || (a.path < b.path ? -1 : 1);

/** For every key, the note its copies are kept as. */
function keepers(notes, keyOf) {
  const kept = new Map();
  for (const note of notes) {
    const key = keyOf(note);
    if (key && (!kept.has(key) || better(note, kept.get(key)) < 0)) kept.set(key, note);
  }
  return (note) => {
    const found = kept.get(keyOf(note));
    return found && found !== note ? found.path : null;
  };
}

/** In order; the first that fits decides. `[category, reason, fits(note, copyOf)]`. */
const RULES = [
  ['voice-sample', 'your-post', (note) => note.label === 'Social posts'],
  ['reference-only', 'data', (note) => note.raw],
  ['retire', 'stub', (note) => note.words <= STUB_WORDS],
  ['merge', 'same-item', (note, copyOf) => copyOf.item],
  ['merge', 'same-title', (note, copyOf) => copyOf.title],
  ['reference-only', 'recording', (note) => ['Recordings', 'Transcripts'].includes(note.label)],
  ['reference-only', 'published', (note) => note.status === 'published'],
  ['reference-only', 'imported', (note) => IMPORTED.includes(note.status)],
  ['reference-only', 'news', (note) => NEWS_TITLE.test(note.title)],
  ['rewrite', 'full', () => true],
];

/**
 * The manifest: one entry for each generated note, with its suggested category
 * and the fields the later steps fill in.
 *
 * @param {ReturnType<typeof describeNote>[]} pool the generated notes
 * @param {ReturnType<typeof describeNote>[]} drafts the drafts, read only to find copies of them
 */
export function buildManifest(pool, drafts, { madeAt }) {
  const notes = pool.filter((note) => !note.leftOut);
  const leftOut = (why) => pool.filter((note) => note.leftOut === why).length;
  // A stub is no home for a longer copy, so only full notes can be kept.
  const full = [...notes, ...drafts].filter((note) => !note.leftOut && note.words > STUB_WORDS);
  const byItem = keepers(full, (note) => note.id);
  const byTitle = keepers(full, (note) => titleKey(note.title));
  const entries = notes.map((note) => {
    const copyOf = { item: byItem(note), title: byTitle(note) };
    const [category, reason] = RULES.find(([, , fits]) => fits(note, copyOf));
    return {
      path: note.path,
      title: note.title,
      id: note.id,
      words: note.words,
      siteStatus: note.status || null,
      suggested: category,
      reason,
      mergeInto: category === 'merge' ? copyOf.item || copyOf.title : null,
      // Filled in by the later steps, in the same step as each rewrite, merge and import.
      approved: null,
      state: 'not-started',
      updatedPath: null,
    };
  });
  return {
    version: INVENTORY_VERSION,
    madeAt,
    leftOutAsPrivate: leftOut('private'),
    leftOutUnread: leftOut('unread'),
    entries: entries.sort((a, b) => (a.path < b.path ? -1 : 1)),
  };
}

/** `[category, reason, how many]` for everything found, in the order of CATEGORIES. */
export function countsOf({ entries }) {
  return Object.keys(CATEGORIES).flatMap((category) =>
    Object.keys(REASONS)
      .map((reason) => [category, reason, entries.filter((entry) => entry.suggested === category && entry.reason === reason).length])
      .filter(([, , count]) => count > 0),
  );
}

const oneLine = (text) => text.replace(/\s+/g, ' ').replace(/[[\]|]/g, ' ').trim();

/** How many notes were left out, and why, in one sentence each. */
export const leftOutWords = ({ leftOutAsPrivate, leftOutUnread }) =>
  `${leftOutAsPrivate} outreach or private notes were left out and are not named. ` +
  `${leftOutUnread} more could not be read, or are over 1 MB, so they could not be checked and are not named either.`;

/** The list the owner reads and approves, as Markdown. */
export function reportOf(manifest) {
  const lines = [
    '# Generated notes: suggested categories',
    '',
    `Made ${manifest.madeAt}. ${manifest.entries.length} notes. ${leftOutWords(manifest)}`,
    '',
    'These are suggestions from simple rules. Nothing was changed, and nothing is rewritten until you approve this list.',
  ];
  for (const [category, about] of Object.entries(CATEGORIES)) {
    const entries = manifest.entries.filter((entry) => entry.suggested === category);
    if (!entries.length) continue;
    lines.push('', `## ${about} (${entries.length})`, '');
    for (const { title, path, words, reason, mergeInto } of entries)
      lines.push(`- ${oneLine(title)} (${words} words). ${REASONS[reason]} \`${path}\`${mergeInto ? ` goes with \`${mergeInto}\`` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}
