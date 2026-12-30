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
 * SOURCES THAT ARE NEWER THAN THE SERVER MAY BE. `designs` and `labs` were
 * added after the others. A server from before them answers "no record
 * source has that name", and the picker then says the list could not be
 * read; every other source in the same pull-down still works.
 *
 * A SOURCE WHOSE ROWS CARRY NO LINK. Most records have a web address (a
 * talk's slides, a certification's verify page, a live piece's own page). A
 * stored recording has none: its audio is not kept, so its row is a title
 * and a day (#1984). Each entry says which kind it is with `hasLink`, and
 * any list of sources that fills a link field is built from the ones that
 * have one (`LINK_RECORD_SOURCE_IDS`, below), so a recording is never
 * offered where it could not be picked. `hasLink` is this build's own note:
 * the server's list has no such field, and recordSources.test.js leaves it
 * out of the comparison by name.
 *
 * A RECORDING'S TRANSCRIPT IS NOT IN ITS ROW. It is private and can be
 * long, so a form that needs it reads the one recording picked, by id, with
 * `loadRecording` below (the Recording hub's own route).
 *
 *   id      the name in the route and in a stored reference
 *   page    the nav id (config/adminNav.js) of the Page that owns the records
 *   label   what the picker calls the records, three words at most
 *   fields  the extra fields a row of this source can carry when a form
 *           asks for them (#1984); empty for a source that has none
 *   hasLink whether a row of this source can carry a web address (this
 *           build's own note, not the server's)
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
  Object.freeze({
    id: 'speaking',
    page: 'speaking',
    label: 'Talks',
    fields: Object.freeze([]),
    hasLink: true,
  }),
  Object.freeze({
    id: 'certifications',
    page: 'certifications',
    label: 'Certifications',
    // `examCode`: the exam's code ("EX-100"), 40 characters at most.
    // `studyGuideUrl`: the link to the exam's study guide (the page that
    // lists its weighted skill areas), a whole https:// address, or '' when
    // the certification stores none.
    fields: Object.freeze(['examCode', 'studyGuideUrl']),
    hasLink: true,
  }),
  Object.freeze({
    id: 'content',
    page: 'live-pages',
    label: 'Live pieces',
    // The piece's summary as plain text, 280 characters at most.
    fields: Object.freeze(['summary']),
    hasLink: true,
  }),
  // Only the stored recordings that have a transcript. A row is the title
  // and the day the recording was stored: no link, no technology, and never
  // the transcript (`loadRecording` reads that, for the one picked).
  Object.freeze({
    id: 'recordings',
    page: 'recording-hub',
    label: 'Recordings',
    fields: Object.freeze([]),
    hasLink: false,
  }),
  // The reference designs kept in the repository, one row for each
  // provider's design: a title, the design's page on the site, and the
  // provider as its technology. A design written in the admin and published
  // is a live piece and is picked from `content`.
  Object.freeze({
    id: 'designs',
    page: 'live-pages',
    label: 'Built-in designs',
    fields: Object.freeze([]),
    hasLink: true,
  }),
  // The labs a visitor can open today: a title, the lab's page on the site,
  // and the provider hubs it is listed under. A lab that is not open yet is
  // not a row.
  Object.freeze({
    id: 'labs',
    page: 'labs',
    label: 'Labs',
    fields: Object.freeze([]),
    hasLink: true,
  }),
]);

/**
 * Sources whose rows carry a link but that the link fields on other Pages
 * do not offer yet. The built-in designs and the labs were added for a
 * piece's related records (lib/relations.js), which names its own sources.
 * The link pickers that are built from the list below (a link row in an
 * application, for one) were written and worded for talks, certifications
 * and live pieces, and a server from before these two sources cannot list
 * them. Offering them there is a decision for those Pages: take a name off
 * this list to do it.
 */
export const NOT_FOR_LINK_FIELDS_YET = Object.freeze(['designs', 'labs']);

/**
 * The sources a link field can be filled from: every source whose rows can
 * carry a web address, in the list's order, but for the ones named above. A
 * list of sources that is built from the whole list reads this one, so a
 * source with no link is left out of it by what the source says about
 * itself, not by its name.
 */
export const LINK_RECORD_SOURCE_IDS = Object.freeze(
  RECORD_SOURCES.filter(
    (source) => source.hasLink && !NOT_FOR_LINK_FIELDS_YET.includes(source.id)
  ).map((source) => source.id)
);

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
 * readers are built on, and for a stored recording
 * functions/src/lib/admin-integrations/recording-picks.js).
 */
const STAND_IN_TITLES = Object.freeze(['Speaking event', 'Certification', 'Article', 'Recording']);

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

/**
 * One stored recording with its transcript, from `GET cms/recordings/{id}`:
 * what a form reads after a recording is picked (#1984). The list of
 * recordings never carries a transcript, so this is the only way to one.
 *
 * The transcript is somebody's own words. This function hands it to the
 * caller and keeps nothing: it is not logged, not stored here, and the id is
 * the only thing in the address.
 *
 * It answers the recording as the server sent it, with anything that is not
 * text made '' (an answer that lacks a field never becomes "undefined" in a
 * box). A failed read reaches the caller as the error `getJSON` throws,
 * whose `status` is 404 when the recording is not there any more.
 *
 * @param {string} id a row's id from the `recordings` source
 * @returns {Promise<{ id: string, title: string, date: string|null, transcript: string }>}
 */
export async function loadRecording(id) {
  const body = await getJSON(`cms/recordings/${encodeURIComponent(id)}`);
  const item = body?.item;
  const text = (value) => (typeof value === 'string' ? value : '');
  return {
    id: text(item?.id) || String(id),
    title: text(item?.title),
    date: text(item?.date) || null,
    transcript: text(item?.transcript),
  };
}
