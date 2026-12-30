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
 *
 * EXTRA FIELDS (#1984). A caller may name extra fields it wants on each row
 * (`fields`, names with commas between them; sources.js says which a source
 * has). Three rules:
 *
 *   - A caller that names none gets the rows exactly as before: the same
 *     fields in the same order, a search of the title only, and the same
 *     query sent to the database. A reader may name a second query for its
 *     extra fields (`fieldsQuery`, readers.js), because a field can be too
 *     large to read for every caller; that query is used only when a field
 *     the reader has was asked for. A reader that names none lists with
 *     its ordinary query either way.
 *   - A name the source does not have is passed over, not refused. The
 *     website is deployed before the server (.claude/CLAUDE.md, "A website
 *     change must work against the server that is live today"), and a
 *     server from before this parameter ignores all of it. So a form must
 *     already cope with a row that lacks the field, and passing an unknown
 *     name over gives it that same row. Refusing would let one new name
 *     break a picker on a server that knows the rest.
 *   - The search text is looked for in the title and in each extra field
 *     asked for. A form that shows a piece's summary finds a piece by a
 *     word in it, as the newsletter's own list did. Only the text a row
 *     carries is searched, so what is found is always what is shown.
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

/** Why `listRecords` answered no rows: the search text, the technology, the limit or the list of extra field names is not usable. */
export const INVALID_INPUT = 'invalid-input';

/** Newest first; a row with no date sorts last. */
const newestFirst = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));

const lower = (value) => String(value || '').toLowerCase();

const NO_FIELDS = Object.freeze([]);

/**
 * A stored record as a row, followed by each extra field asked for. With
 * none asked for it is the reader's row and nothing else.
 */
function rowWith(reader, doc, asked) {
  const extra = asked.map((name) => [name, reader.fields[name](doc)]);
  return { ...reader.toRow(doc), ...Object.fromEntries(extra) };
}

/**
 * The query to list a source with: the reader's query for its extra fields
 * when one of them was asked for and the reader names such a query,
 * otherwise its ordinary query.
 */
const queryFor = (reader, asked) => (asked.length > 0 && reader.fieldsQuery) || reader.listQuery;

/**
 * A reader's records: what its own function answers, for records kept as
 * code (readers.js, `docs`), otherwise what its query answers.
 */
const docsOf = (store, reader, asked) =>
  reader.docs ? reader.docs() : store.queryDocs(reader.container, queryFor(reader, asked), []);

/**
 * The rows a picker is offered: the reader's own rule for its list, when it
 * names one (readers.js, `offered`), over the rows already read. Only
 * `listRecords` asks; `readRecordRows` answers every row.
 */
const offeredRows = (store, reader, rows) => (reader.offered ? reader.offered(store, rows) : rows);

/**
 * The rows a reader's query answers that pass its rule, as rows, newest
 * first. `asked` is the extra fields each row is to carry, already held to
 * the ones the reader has.
 */
async function rowsOf(store, reader, asked = NO_FIELDS) {
  const docs = await docsOf(store, reader, asked);
  return docs
    .filter((doc) => !reader.accepts || reader.accepts(doc))
    .map((doc) => rowWith(reader, doc, asked))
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

/**
 * The extra field names asked for: one text with commas between the names,
 * as the address carries it. Each name once, in the order given; none when
 * the option is absent or empty. An error when it is not text or is too long.
 */
function fieldsOption(value) {
  const named = textOption('fields', value);
  if (named.error) return named;
  const names = named.value
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return { value: [...new Set(names)] };
}

/** The four options, checked: `{ q, technology, limit, fields }`, or `{ error }` naming the first that is wrong. */
function checkOptions({ q, technology, limit, fields }) {
  const checked = {
    q: textOption('q', q),
    technology: textOption('technology', technology),
    limit: limitOption(limit),
    fields: fieldsOption(fields),
  };
  const wrong = Object.values(checked).find((option) => option.error);
  if (wrong) return wrong;
  return Object.fromEntries(Object.entries(checked).map(([name, option]) => [name, option.value]));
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

/**
 * Whether the text asked for is in a row's title, or in one of the extra
 * fields the row was asked to carry; capitals are ignored, and no text keeps
 * every row. With no extra field asked for, only the title is searched.
 */
const textFound = (row, wanted, asked) =>
  !wanted ||
  [row.title, ...asked.map((name) => row[name])].some((value) => lower(value).includes(lower(wanted)));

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

  /** Of the extra field names asked for, the ones this reader has. Any other name is passed over. */
  const fieldsOf = (reader, names) => names.filter((name) => Object.hasOwn(reader.fields || {}, name));

  return {
    /**
     * Every row a source may offer, newest first, or null for an id that is
     * not a source. Not searched, not filtered and not cut to a limit: the
     * evidence import picker (ambassador/evidence.js) reads this and marks
     * what is already imported. A row here never carries an extra field:
     * those are answered only by `listRecords`, to a caller that asks.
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
     *   q           text the title must contain; capitals are ignored.
     *               When extra fields are asked for, the text may be in
     *               one of them instead
     *   technology  a technology the row must name exactly; capitals are
     *               ignored. A row that names several (a talk) matches when
     *               any one of them is the technology asked for
     *   limit       how many rows to answer (50 when not given, 200 at most)
     *   fields      extra fields each row is to carry, as names with commas
     *               between them ("summary"). A name the source does not
     *               have is passed over; the header of this file says why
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
     * @param {{ q?: string, technology?: string, limit?: number|string, fields?: string }} [options]
     */
    async listRecords(store, sourceId, options = {}) {
      const reader = readerOf(sourceId);
      if (!reader) return { ok: false, reason: UNKNOWN_SOURCE };
      const checked = checkOptions(options || {});
      if (checked.error) return { ok: false, reason: INVALID_INPUT, error: checked.error };

      const asked = fieldsOf(reader, checked.fields);
      const all = await offeredRows(store, reader, await rowsOf(store, reader, asked));
      const matching = all.filter(
        (row) => textFound(row, checked.q, asked) && namesTechnology(row, checked.technology)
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
