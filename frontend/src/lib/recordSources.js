/**
 * The browser's half of the record sources (#1951).
 *
 * A record source is one kind of record an admin Page already holds that any
 * other Page may offer as a pull-down or a search: talks, certifications,
 * the pieces visitors can open. A Page that offers one keeps a reference
 * (which source, which id) and reads the record when it needs it; nothing is
 * stored twice. `RecordPicker`
 * (components/admin/shared/RecordPicker.jsx) is the one component that
 * shows a source.
 *
 * The list below is a copy of the server's
 * (functions/src/lib/record-sources/sources.js), which is the one that
 * decides what may be listed and by whom. recordSources.test.js fails when
 * the two differ, so add a source on the server first and then here.
 *
 * ONE SERVER SOURCE IS NOT HERE YET: `recordings`, the Recording Hub's
 * stored recordings that have a transcript (#1984). It waits for the
 * website change that gives the interview form its picker, for two reasons.
 * A merge deploys the website by itself, so a source listed here is asked
 * for at once, and the server that is live until its own deploy does not
 * know this one. And a links list offers every source on this list
 * (components/admin/ambassador/linkRows.js LINK_SOURCES), while a recording
 * has no link to give. So that change adds the source here together with
 * the form that uses it, and keeps it out of links lists.
 * recordSources.test.js names the source as not yet offered, and fails for
 * any other server source that is missing here.
 *
 *   id      the name in the route and in a stored reference
 *   page    the nav id (config/adminNav.js) of the Page that owns the records
 *   label   what the picker calls the records, three words at most
 *   fields  the extra fields a row of this source can carry when a form
 *           asks for them (#1984); empty for a source that has none
 *
 * EXTRA FIELDS. Every row has the same few fields. A form that needs one
 * more thing about a record asks for it by name, `loadRecords(source,
 * { fields: ['summary'] })`, and reads it with `recordField`. Two things to
 * know before using one:
 *
 *   - The server may be older than this build (a merge deploys the website
 *     by itself, and the server only when the owner runs its deploy). A
 *     server from before extra fields ignores the request for them and
 *     answers rows without the field. `recordField` answers '' for such a
 *     row, so a form built on it keeps working and simply fills less.
 *   - The search then also looks in the fields asked for, so a live piece
 *     is found by a word in its summary. An older server searches titles
 *     only.
 */
import { getJSON } from '@/lib/api';

export const RECORD_SOURCES = Object.freeze([
  Object.freeze({ id: 'speaking', page: 'speaking', label: 'Talks', fields: Object.freeze([]) }),
  Object.freeze({
    id: 'certifications',
    page: 'certifications',
    label: 'Certifications',
    // `examCode`: the exam's code ("EX-100"), 40 characters at most.
    // `studyGuideUrl`: the link to the exam's study guide (the page that
    // lists its weighted skill areas), a whole https:// address, or '' when
    // the certification stores none.
    fields: Object.freeze(['examCode', 'studyGuideUrl']),
  }),
  Object.freeze({
    id: 'content',
    page: 'live-pages',
    label: 'Live pieces',
    // The piece's summary as plain text, 280 characters at most.
    fields: Object.freeze(['summary']),
  }),
]);

/** The entry for an id, or null. */
export function recordSourceById(id) {
  return RECORD_SOURCES.find((source) => source.id === id) || null;
}

/** The longest search text the route takes; the picker's search box stops there. */
export const RECORD_QUERY_MAX_CHARS = 100;

/** How many rows the route answers when no limit is named. */
export const RECORD_LIMIT_DEFAULT = 50;

/** The most rows one request gets, whatever limit it names. */
export const RECORD_LIMIT_MAX = 200;

const NO_ROWS = Object.freeze([]);

/**
 * A row's link, when it is one a link field can take: a whole web address
 * that starts with http:// or https://. '' for a row with no link, or with
 * anything else in its place.
 *
 * A form whose field is a link by nature (a talk's slides link, a post's
 * address) fills the field with this and keeps nothing else of the record.
 * `PickRecordButton` (components/admin/shared/PickRecordButton.jsx) is the
 * control that does it.
 */
export function recordLink(row) {
  const link = typeof row?.url === 'string' ? row.url.trim() : '';
  return /^https?:\/\/\S+$/i.test(link) ? link : '';
}

/**
 * What the server calls a record that has no name of its own: one of these
 * words followed by the record's id ("Article 123"). The words are the
 * server's (functions/src/lib/ambassador/import-readers.js, which the record
 * readers are built on).
 */
const STAND_IN_TITLES = Object.freeze(['Speaking event', 'Certification', 'Article']);

/**
 * A row's title as words a form could show beside its link, or '' when the
 * record has no name of its own and the title is only the server's stand-in
 * for one. A stand-in says nothing to a reader, so a form that fills a label
 * from a pick leaves the label empty instead.
 *
 * The stand-in must name this row's own id, so a real title that merely
 * starts with one of the words ("Certification paths compared") is kept.
 */
export function recordTitle(row) {
  const title = typeof row?.title === 'string' ? row.title.trim() : '';
  const standIn = STAND_IN_TITLES.some((words) => title === `${words} ${row?.id}`);
  return standIn ? '' : title;
}

/**
 * An extra field of a row, as text without the spaces around it. '' when
 * the row does not carry it: the form did not ask for it, the source has no
 * such field, the record has none, or the server is older than the field.
 *
 * @param {object|null|undefined} row a row from `loadRecords`
 * @param {string} name a name from the source's `fields`
 * @returns {string}
 */
export function recordField(row, name) {
  const value = row && Object.hasOwn(row, name) ? row[name] : '';
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * The rows of one source that match a search, from
 * `GET cms/records/{source}`. The search and the technology filter run on
 * the server.
 *
 * @param {string} source a source id from RECORD_SOURCES
 * @param {{ q?: string, technology?: string, limit?: number, fields?: string[] }} [options]
 *   `q` is text the title must contain, `technology` one technology the row
 *   must name, `limit` how many rows to answer. `fields` names the extra
 *   fields each row is to carry (the source's `fields` lists them); the
 *   search text may then be in one of those instead of the title. Read an
 *   extra field with `recordField`, because a row may lack it. Empty values
 *   are left off.
 * @returns {Promise<{ rows: Array<{ id: string, title: string, date: string|null, url: string|null, technology: string, technologies?: string[], summary?: string, examCode?: string, studyGuideUrl?: string }>, total: number, technologies: string[] }>}
 *   `total` is how many rows matched before the limit; `technologies` is
 *   every technology the source's rows name, whatever the search. A row's
 *   own `technology` is the one technology it names, or ''. A talk may name
 *   several, so a talk's row also has `technologies`, the whole list (its
 *   `technology` is then the first of them), and the filter finds the talk
 *   under each. Certification and live-piece rows have no such list. A row
 *   may also carry the extra fields asked for with `fields` (a live piece's
 *   `summary`, a certification's `examCode` and `studyGuideUrl`), as text,
 *   after its own; it lacks them when the server is older than the field.
 */
export async function loadRecords(source, { q = '', technology = '', limit, fields } = {}) {
  const query = new URLSearchParams();
  if (q.trim()) query.set('q', q.trim());
  if (technology) query.set('technology', technology);
  if (limit) query.set('limit', String(limit));
  const names = Array.isArray(fields) ? fields.filter(Boolean) : [];
  if (names.length > 0) query.set('fields', names.join(','));
  const qs = query.toString();
  const body = await getJSON(`cms/records/${encodeURIComponent(source)}${qs ? `?${qs}` : ''}`);
  const rows = Array.isArray(body?.rows) ? body.rows : NO_ROWS;
  return {
    rows,
    total: Number.isInteger(body?.total) ? body.total : rows.length,
    technologies: Array.isArray(body?.technologies) ? body.technologies : NO_ROWS,
  };
}
