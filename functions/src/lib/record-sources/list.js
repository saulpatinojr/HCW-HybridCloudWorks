/**
 * list.js — search one record source (sources.js) and answer its rows.
 *
 * WHERE THE SEARCH RUNS. On the server, in memory: the source's reader
 * (readers.js) reads its newest 500 records at most, each row is held to the
 * reader's own rule, and the search text and the technology filter are then
 * applied here. That is enough while a source holds a few hundred records.
 * It is also the limit to know about: a source with more than 500 records is
 * searched only in its newest 500. The fix, when a source gets there, is to
 * move the search text and the filter into the reader's query.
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

/**
 * Every row a source may offer, newest first, or null for an id that is not
 * a source. Not searched, not filtered and not cut to a limit: the evidence
 * import picker (ambassador/evidence.js) reads this and marks what is
 * already imported.
 *
 * @param {{ queryDocs: Function }} store
 * @param {string} sourceId
 * @returns {Promise<Array<{id: string, title: string, date: string|null, url: string|null, technology: string}>|null>}
 */
export async function readRecordRows(store, sourceId) {
  const source = recordSourceById(sourceId);
  const reader = source ? RECORD_READERS[source.id] : null;
  if (!reader) return null;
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
 * Each technology the rows name, once, sorted by name. Two spellings that
 * differ only in capitals count as one, spelled as the newest record has it,
 * because the filter itself ignores capitals.
 */
function technologiesOf(rows) {
  const spelled = new Map();
  for (const row of rows) {
    const key = lower(row.technology);
    if (key && !spelled.has(key)) spelled.set(key, row.technology);
  }
  return [...spelled.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/**
 * The rows of one source that match a search.
 *
 *   q           text the title must contain; capitals are ignored
 *   technology  a technology the row must name exactly; capitals are ignored
 *   limit       how many rows to answer (50 when not given, 200 at most)
 *
 * Answers `{ ok: true, rows, total, technologies }`: `rows` is the matches
 * cut to `limit`, `total` is how many matched before the cut, and
 * `technologies` is every technology the source's rows name, whatever the
 * search, so a picker can offer the filter. Or `{ ok: false, reason }`:
 * UNKNOWN_SOURCE for an id that is not a source, INVALID_INPUT (with an
 * `error` sentence written here, the shape this repository's validators
 * answer) for an option that is not usable.
 *
 * @param {{ queryDocs: Function }} store
 * @param {string} sourceId
 * @param {{ q?: string, technology?: string, limit?: number|string }} [options]
 */
export async function listRecords(store, sourceId, options = {}) {
  const source = recordSourceById(sourceId);
  if (!source || !RECORD_READERS[source.id]) return { ok: false, reason: UNKNOWN_SOURCE };
  const checked = checkOptions(options || {});
  if (checked.error) return { ok: false, reason: INVALID_INPUT, error: checked.error };

  const all = await readRecordRows(store, source.id);
  const matching = all.filter(
    (row) =>
      (!checked.q || lower(row.title).includes(lower(checked.q))) &&
      (!checked.technology || lower(row.technology) === lower(checked.technology))
  );
  return {
    ok: true,
    rows: matching.slice(0, checked.limit),
    total: matching.length,
    technologies: technologiesOf(all),
  };
}
