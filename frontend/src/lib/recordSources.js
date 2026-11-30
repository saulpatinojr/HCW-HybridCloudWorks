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
 *   id     the name in the route and in a stored reference
 *   page   the nav id (config/adminNav.js) of the Page that owns the records
 *   label  what the picker calls the records, three words at most
 */
import { getJSON } from '@/lib/api';

export const RECORD_SOURCES = Object.freeze([
  Object.freeze({ id: 'speaking', page: 'speaking', label: 'Talks' }),
  Object.freeze({ id: 'certifications', page: 'certifications', label: 'Certifications' }),
  Object.freeze({ id: 'content', page: 'live-pages', label: 'Live pieces' }),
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
 * The rows of one source that match a search, from
 * `GET cms/records/{source}`. The search and the technology filter run on
 * the server.
 *
 * @param {string} source a source id from RECORD_SOURCES
 * @param {{ q?: string, technology?: string, limit?: number }} [options]
 *   `q` is text the title must contain, `technology` one technology the row
 *   must name, `limit` how many rows to answer. Empty values are left off.
 * @returns {Promise<{ rows: Array<{ id: string, title: string, date: string|null, url: string|null, technology: string, technologies?: string[] }>, total: number, technologies: string[] }>}
 *   `total` is how many rows matched before the limit; `technologies` is
 *   every technology the source's rows name, whatever the search. A row's
 *   own `technology` is the one technology it names, or ''. A talk may name
 *   several, so a talk's row also has `technologies`, the whole list (its
 *   `technology` is then the first of them), and the filter finds the talk
 *   under each. Certification and live-piece rows have no such list.
 */
export async function loadRecords(source, { q = '', technology = '', limit } = {}) {
  const query = new URLSearchParams();
  if (q.trim()) query.set('q', q.trim());
  if (technology) query.set('technology', technology);
  if (limit) query.set('limit', String(limit));
  const qs = query.toString();
  const body = await getJSON(`cms/records/${encodeURIComponent(source)}${qs ? `?${qs}` : ''}`);
  const rows = Array.isArray(body?.rows) ? body.rows : NO_ROWS;
  return {
    rows,
    total: Number.isInteger(body?.total) ? body.total : rows.length,
    technologies: Array.isArray(body?.technologies) ? body.technologies : NO_ROWS,
  };
}
