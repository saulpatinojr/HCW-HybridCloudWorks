/**
 * sort-record.js: which one group an old record belongs to, and why. Pure:
 * no store, no clock.
 *
 * The groups are tried in the order of `GROUPS` and the first that fits
 * wins. Only the two "copy" groups say the text is kept somewhere else, and
 * a record enters them only when every sentence in every field was found
 * there. A shared title, a shared web name or a stored link is never enough
 * on its own. Anything the check could not read ends in `not-sorted`.
 */
import { RUN, runsOf, wordsNotIn } from './compare-text.js';
import { pieceWords } from './old-record.js';

export const GROUPS = Object.freeze([
  'copy-current',
  'copy-kept',
  'note',
  'different-text',
  'only-here',
  'empty',
  'not-sorted',
]);

/** Fewer words than this is "empty or nearly empty". */
export const NEAR_EMPTY_WORDS = 25;
/** Fewer web addresses, or fewer pictures, than this do not count as something to keep. */
export const FEW_ADDRESSES = 5;

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Another record's text, made ready once and then compared with any number of old records. */
export function readyToCompare(fields) {
  const lists = fields.flatMap((field) => field.lists);
  const phrases = [...lists.map((words) => words.join(' ')), ...fields.flatMap((field) => field.pieces)];
  return {
    runs: runsOf(lists),
    text: ` ${phrases.join(' | ')} `,
    addresses: new Set(fields.flatMap((field) => field.addresses)),
  };
}

/**
 * How much of an old record another record holds.
 *
 * @returns {{ total: number, missing: number, percent: number, missingIn: string[], short: number, shortIn: string[], addresses: number }}
 *   `missing` words of its sentences that are not there, out of `total`, and
 *   the fields they are in; `short` words of short values that are not there,
 *   and their fields; `addresses` it links to that are not there.
 */
export function compareRecord(record, other) {
  const result = { total: record.words, missing: 0, percent: 0, missingIn: [], short: 0, shortIn: [], addresses: 0 };
  const addresses = new Set();
  for (const field of record.fields) {
    const absent = field.lists.reduce((sum, words) => sum + wordsNotIn(words, other.runs), 0);
    if (absent) result.missingIn.push(field.name);
    result.missing += absent;
    const short = pieceWords(field.pieces.filter((piece) => !other.text.includes(` ${piece} `)));
    if (short) result.shortIn.push(field.name);
    result.short += short;
    for (const address of field.addresses) if (!other.addresses.has(address)) addresses.add(address);
  }
  result.addresses = addresses.size;
  if (result.total > 0) result.percent = Math.floor(((result.total - result.missing) / result.total) * 100);
  return result;
}

/** Every sentence is there, and next to nothing else is missing. */
export const isCopy = (result) =>
  result.total >= RUN && result.missing === 0 && result.short < NEAR_EMPTY_WORDS && result.addresses < FEW_ADDRESSES;

const LIKENESS = Object.freeze({
  link: 'linked by id',
  slug: 'the same web name',
  title: 'the same title',
});

/** How many fields a reason names. */
const FIELDS_NAMED = 5;

const namesOf = (fields) =>
  ` (${fields.slice(0, FIELDS_NAMED).join(', ')}${fields.length > FIELDS_NAMED ? ` and ${fields.length - FIELDS_NAMED} more` : ''})`;

/** What was not found, as one sentence, or '' when all of it was. */
function notFoundSentence(result) {
  const parts = [
    result.missing && `${plural(result.missing, 'word')} of ${result.total}${namesOf(result.missingIn)}`,
    result.short && `${plural(result.short, 'word')} in short values${namesOf(result.shortIn)}`,
    result.addresses && plural(result.addresses, 'web address', 'web addresses'),
  ].filter(Boolean);
  return parts.length ? ` Not found there: ${parts.join('; ')}.` : '';
}

/** The best of the results that make this record a copy, or null. */
const copyAmong = (results) =>
  results
    .filter((entry) => isCopy(entry.result))
    .sort((a, b) => a.result.short + a.result.addresses - b.result.short - b.result.addresses)[0] || null;

const WHERE = Object.freeze({
  current: { group: 'copy-current', words: 'an article that is still in the current store' },
  archived: { group: 'copy-kept', words: 'an article in the archive of the current store' },
  version: { group: 'copy-kept', words: 'a kept version of an article' },
});

function copyGroup(results) {
  for (const place of ['current', 'archived', 'version']) {
    const found = copyAmong(results.filter((entry) => entry.place === place));
    if (found) {
      return {
        group: WHERE[place].group,
        reason: `Every sentence of it is in ${WHERE[place].words} (${LIKENESS[found.by]}).${notFoundSentence(found.result)}`,
      };
    }
  }
  return null;
}

const isKept = (like) => like.place === 'current' || like.place === 'archived';

const isNearEmpty = (record) => record.words + record.shortWords < NEAR_EMPTY_WORDS && record.addresses < FEW_ADDRESSES && record.pictures < FEW_ADDRESSES;

/** Linked by id to an article that is kept, and with next to nothing of its own to lose. */
function linkedWithNoText(record, likes) {
  if (record.words > 0 || !isNearEmpty(record)) return null;
  const linked = likes.find((like) => like.by === 'link' && isKept(like));
  if (!linked) return null;
  return {
    group: WHERE[linked.place].group,
    reason: `Linked by id to ${WHERE[linked.place].words}. The old record has ${sizeWords(record)}.`,
  };
}

function noteGroup(record, note) {
  const marks = [...record.noteMarks];
  if (note?.by === 'id') marks.push('its id is the id of a Second Brain note');
  if (note?.by === 'title') marks.push('a Second Brain note has the same title');
  if (!marks.length) return null;
  const same = note?.result && isCopy(note.result) ? ' Every sentence of it is in that note.' : '';
  return { group: 'note', reason: `Looks like a note: ${marks.join('; ')}.${same}` };
}

function differentGroup(results) {
  const best = [...results].sort((a, b) => b.result.percent - a.result.percent)[0];
  if (!best) return null;
  return {
    group: 'different-text',
    match: best.result.percent,
    reason: `Not a copy. An article is like it (${LIKENESS[best.by]}), but not all of the old text is there: ${best.result.percent}% of the words in its sentences.${notFoundSentence(best.result)}`,
  };
}

/** How much a record holds, for example "12 words of text, 2 web addresses, 1 picture". */
function sizeWords(record) {
  const words = record.words + record.shortWords;
  return [
    words ? `${plural(words, 'word')} of text` : 'no text',
    record.addresses && plural(record.addresses, 'web address', 'web addresses'),
    record.pictures && plural(record.pictures, 'picture'),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Said when an article like it exists but may be deleted by the site's own clean-up. */
function notKeptSentence(likes) {
  if (likes.some((like) => like.place === 'trash')) return ' An article like it is in the trash, which is emptied after a while.';
  if (likes.some((like) => like.place === 'rejected')) return ' An article like it was rejected, and rejected articles are deleted after a while.';
  return '';
}

/**
 * The group of one record.
 *
 * @param {object} record from old-record.js
 * @param {object} seen what was found for it
 * @param {{ by: 'link'|'slug'|'title', place: 'current'|'archived'|'rejected'|'trash' }[]} seen.likes articles it may be a copy of
 * @param {{ by: string, place: 'current'|'archived'|'version', result: object }[]} seen.results those whose text was compared
 * @param {{ by: 'id'|'title', result?: object }|null} seen.note a matching Second Brain note
 * @param {boolean} seen.comparedAll false when the current store, or an article like this one, was not read
 */
export function sortRecord(record, { likes, results, note, comparedAll }) {
  const sure = copyGroup(results) || linkedWithNoText(record, likes) || noteGroup(record, note);
  if (sure) return sure;
  if (isNearEmpty(record)) return { group: 'empty', reason: `It has ${sizeWords(record)} in all its fields.` };
  if (!comparedAll) {
    return { group: 'not-sorted', reason: 'The articles it had to be compared with could not all be read.' };
  }
  return (
    differentGroup(results) || {
      group: 'only-here',
      reason: `It has ${sizeWords(record)}, and no kept article has its id, web name or title.${notKeptSentence(likes)}`,
    }
  );
}
