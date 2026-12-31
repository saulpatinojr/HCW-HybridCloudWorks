/**
 * sort-record.js: which one group an old record belongs to, and why. Pure:
 * no store, no clock.
 *
 * The groups are tried in the order of `GROUPS` and the first that fits
 * wins. Only the two "copy" groups say the text is kept somewhere else, and
 * a record enters them only when every word of its text was found there. A
 * shared title, a shared web name or a stored link is never enough on its
 * own. Anything the check could not read ends in `not-sorted`.
 */
import { RUN, runsOf, wordsNotIn } from './compare-text.js';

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

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * How much of an old record's text another record holds.
 *
 * @param {{ fields: object[] }} record from old-record.js
 * @param {string[][][]} sources the other record's texts: a list of lists of words for each field
 * @returns {{ missing: number, main: number, percent: number, besides: string[] }}
 *   `missing` words of the main text that are not there, out of `main`;
 *   `besides` names each short field with words that are not there.
 */
export function compareRecord(record, sources) {
  const runs = runsOf(sources.flat());
  let missing = 0;
  let main = 0;
  const besides = [];
  // A record with short text only: that text is then what has to be found.
  const shortOnly = !record.fields.some((field) => field.main);
  for (const field of record.fields) {
    const absent = field.lists.reduce((sum, words) => sum + wordsNotIn(words, runs), 0);
    if (field.main || shortOnly) {
      main += field.words;
      missing += absent;
    } else if (absent > 0) besides.push(`${field.name} (${plural(absent, 'word')})`);
  }
  const percent = main > 0 ? Math.floor(((main - missing) / main) * 100) : 0;
  return { missing, main, percent, besides };
}

const isCopy = (result) => result.main >= RUN && result.missing === 0;

const LIKENESS = Object.freeze({
  link: 'linked by id',
  slug: 'the same web name',
  title: 'the same title',
});

/** How many short fields a reason names. */
const BESIDES_NAMED = 5;

const besidesSentence = (result) =>
  result.besides.length
    ? ` Short text that is only in the old record: ${result.besides.slice(0, BESIDES_NAMED).join(', ')}${
        result.besides.length > BESIDES_NAMED ? ' and more' : ''
      }.`
    : '';

/** The best of the results that make this record a copy, or null. */
const copyAmong = (results) => results.filter((entry) => isCopy(entry.result)).sort((a, b) => a.result.besides.length - b.result.besides.length)[0] || null;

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
        reason: `All of its text is in ${WHERE[place].words} (${LIKENESS[found.by]}).${besidesSentence(found.result)}`,
      };
    }
  }
  return null;
}

/** Linked by id to an article that is kept, and with no main text of its own to lose. */
function linkedWithNoText(record, likes) {
  if (record.words > 0) return null;
  const linked = likes.find((like) => like.by === 'link' && like.place !== 'trash');
  if (!linked) return null;
  return {
    group: WHERE[linked.place].group,
    reason: `Linked by id to ${WHERE[linked.place].words}. The old record has no text of more than a few words.`,
  };
}

function noteGroup(record, note) {
  const marks = [...record.noteMarks];
  if (note?.by === 'id') marks.push('its id is the id of a Second Brain note');
  if (note?.by === 'title') marks.push('a Second Brain note has the same title');
  if (!marks.length) return null;
  const same = note?.result && isCopy(note.result) ? ' All of its text is in that note.' : '';
  return { group: 'note', reason: `Looks like a note: ${marks.join('; ')}.${same}` };
}

function differentGroup(results) {
  const best = [...results].sort((a, b) => b.result.percent - a.result.percent)[0];
  if (!best) return null;
  const { percent, missing, main } = best.result;
  return {
    group: 'different-text',
    match: percent,
    reason: `Not a copy. An article is like it (${LIKENESS[best.by]}), but the text differs: ${percent}% of its text is there, and ${plural(missing, 'word')} of ${main} not.`,
  };
}

/**
 * The group of one record.
 *
 * @param {object} record from old-record.js
 * @param {object} seen what was found for it
 * @param {{ by: 'link'|'slug'|'title', place: 'current'|'archived'|'trash' }[]} seen.likes articles it may be a copy of
 * @param {{ by: string, place: 'current'|'archived'|'version', result: object }[]} seen.results those whose text was compared
 * @param {{ by: 'id'|'title', result?: object }|null} seen.note a matching Second Brain note
 * @param {boolean} seen.comparedAll false when the current store, or an article like this one, was not read
 */
export function sortRecord(record, { likes, results, note, comparedAll }) {
  const sure = copyGroup(results) || linkedWithNoText(record, likes) || noteGroup(record, note);
  if (sure) return sure;
  if (record.words < NEAR_EMPTY_WORDS) {
    return {
      group: 'empty',
      reason: record.words === 0 ? 'No text of more than a few words in any field.' : `Only ${plural(record.words, 'word')} of text in all its fields.`,
    };
  }
  if (!comparedAll) {
    return { group: 'not-sorted', reason: 'The articles it had to be compared with could not all be read.' };
  }
  const different = differentGroup(results);
  if (different) return different;
  const trashed = likes.some((like) => like.place === 'trash');
  return {
    group: 'only-here',
    reason: `${plural(record.words, 'word')} of text, and no kept article has its id, web name or title.${
      trashed ? ' An article like it is in the trash, which is emptied after a while.' : ''
    }`,
  };
}
