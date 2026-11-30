/**
 * list.js — search one record source (sources.js) and answer its rows.
 *
 * WHERE THE SEARCH RUNS. On the server, in memory: the source's reader
 * (readers.js) reads at most 500 of its records, each row is held to the
 * reader's own rule, the rows are sorted newest first, and the search text
 * and the technology filter are then applied here. That is enough while a
 * source holds a few hundred records.
 *
 * THE LIMIT TO KNOW ABOUT. The 500 are read in no promised order: the
 * queries carry no ORDER BY, and the sort happens here, on what came back.
 * So a source with more than 500 records is searched only in whichever 500
 * the database returned, which need not be the newest, and a record outside
 * them cannot be found. No source is that large today. The queries are left
 * without ORDER BY on purpose: the database leaves a record out of an
 * ordered answer when it lacks the field ordered by, and that would drop
 * records without saying so. The fix, when a source nears 500, is to move
 * the search text and the filter into the reader's query and to page through
 * the answer.
 */
import { RECORD_READERS } from './readers.js';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX,
  RECORD_QUERY_MAX_CHARS,
  recordSourceById,
} from './sources.js';

/** Why `listRecords` answered no rows: the id is not on the list of sources. */
export const UNKNOWN_SOURCE = 'unknown-source';

/** Why `listRecords` answered no rows: the search text, the technology or the limit is not usable. */
export const INVALID_INPUT = 'invalid-input';

/** Newest first; a row with no date sorts last. */
const newestFirst = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));

const lower = (value) => String(value || '').toLowerCase();

/** The rows a reader's query answers that pass its rule, as rows, newest first. */
async function rowsOf(store, reader) {
  const docs = await store.queryDocs(reader.container, reader.listQuery, []);
  return docs
    .filter((doc) => !reader.accepts || reader.accepts(doc))
    .map((doc) => reader.toRow(doc))
    .sort(newestFirst);
}

/** A text option, trimmed: `{ value }`, or `{ error }` when it is not text or is too long. */
function textOption(name, value) {
  if (value === undefined || value === null) return { value: '' };
  if (typeof value !== 'string') return { error: `${name} must be text` };
  const trimmed = value.trim();
  if (trimmed.length > RECORD_QUERY_MAX_CHARS) {
    return { error: `${name} must be ${RECORD_QUERY_MAX_CHARS} characters or fewer` };
  }
  return { value: trimmed };
}

/** The limit: the default when none is named, never more than the most allowed, an error when it is not a count. */
function limitOption(value) {
  if (value === undefined || value === null || value === '') return { value: RECORD_LIMIT_DEFAULT };
  const count = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(count) || count < 1) {
    return { error: 'limit must be a whole number, 1 or more' };
  }
  return { value: Math.min(count, RECORD_LIMIT_MAX) };
}

/** The three options, checked: `{ q, technology, limit }`, or `{ error }` naming the first that is wrong. */
function checkOptions({ q, technology, limit }) {
  const search = textOption('q', q);
  if (search.error) return search;
  const tech = textOption('technology', technology);
  if (tech.error) return tech;
  const count = limitOption(limit);
  if (count.error) return count;
  return { q: search.value, technology: tech.value, limit: count.value };
}

/**
 * Every technology a row names. A row of a kind that may name several (a
 * talk) carries them as `technologies`; any other row names the one in
 * `technology`, or none.
 */
const namesOf = (row) => (Array.isArray(row.technologies) ? row.technologies : [row.technology]);

/** Whether a row names the technology asked for; capitals are ignored, and no technology asked for keeps every row. */
const namesTechnology = (row, wanted) =>
  !wanted || namesOf(row).some((name) => lower(name) === lower(wanted));

/** Whether a row's title contains the text asked for; capitals are ignored, and no text keeps every row. */
const titleHas = (row, wanted) => !wanted || lower(row.title).includes(lower(wanted));

/**
 * Each technology the rows name, once, sorted by name. Two spellings that
 * differ only in capitals count as one, spelled as the newest of the rows
 * read has it, because the filter itself ignores capitals. A row that names
 * several adds each of them, so it is found under every one.
 */
function technologiesOf(rows) {
  const spelled = new Map();
  for (const name of rows.flatMap(namesOf)) {
    const key = lower(name);
    if (key && !spelled.has(key)) spelled.set(key, name);
  }
  return [...spelled.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/**
 * The two reads below, over a list of sources and their readers. The app
 * uses the real lists (the exports at the foot of this file). The lists are
 * parameters so a test can add a made-up source without it ever being a
 * real one.
 *
 * @param {object} [lists]
 * @param {(id: string) => object|null} [lists.sourceById] the entry for a source id, or null
 * @param {Record<string, object>} [lists.readers] the reader of each source, by id
 */
export function createRecordLister({ sourceById = recordSourceById, readers = RECORD_READERS } = {}) {
  /** The reader of a source that is on the list, or null. */
  const readerOf = (sourceId) => {
    const source = sourceById(sourceId);
    return source && Object.hasOwn(readers, source.id) ? readers[source.id] : null;
  };

  return {
    /**
     * Every row a source may offer, newest first, or null for an id that is
     * not a source. Not searched, not filtered and not cut to a limit: the
     * evidence import picker (ambassador/evidence.js) reads this and marks
     * what is already imported.
     *
     * @param {{ queryDocs: Function }} store
     * @param {string} sourceId
     * @returns {Promise<Array<{id: string, title: string, date: string|null, url: string|null, technology: string, technologies?: string[]}>|null>}
     */
    async readRecordRows(store, sourceId) {
      const reader = readerOf(sourceId);
      return reader ? rowsOf(store, reader) : null;
    },

    /**
     * The rows of one source that match a search.
     *
     *   q           text the title must contain; capitals are ignored
     *   technology  a technology the row must name exactly; capitals are
     *               ignored. A row that names several (a talk) matches when
     *               any one of them is the technology asked for
     *   limit       how many rows to answer (50 when not given, 200 at most)
     *
     * Answers `{ ok: true, rows, total, technologies }`: `rows` is the
     * matches cut to `limit`, `total` is how many matched before the cut,
     * and `technologies` is every technology the source's rows name,
     * whatever the search, so a picker can offer the filter. Or
     * `{ ok: false, reason }`: UNKNOWN_SOURCE for an id that is not a
     * source, INVALID_INPUT (with an `error` sentence written here, the
     * shape this repository's validators answer) for an option that is not
     * usable.
     *
     * @param {{ queryDocs: Function }} store
     * @param {string} sourceId
     * @param {{ q?: string, technology?: string, limit?: number|string }} [options]
     */
    async listRecords(store, sourceId, options = {}) {
      const reader = readerOf(sourceId);
      if (!reader) return { ok: false, reason: UNKNOWN_SOURCE };
      const checked = checkOptions(options || {});
      if (checked.error) return { ok: false, reason: INVALID_INPUT, error: checked.error };

      const all = await rowsOf(store, reader);
      const matching = all.filter(
        (row) => titleHas(row, checked.q) && namesTechnology(row, checked.technology)
      );
      return {
        ok: true,
        rows: matching.slice(0, checked.limit),
        total: matching.length,
        technologies: technologiesOf(all),
      };
    },
  };
}

/** The two reads over the real list of sources. */
export const { readRecordRows, listRecords } = createRecordLister();
