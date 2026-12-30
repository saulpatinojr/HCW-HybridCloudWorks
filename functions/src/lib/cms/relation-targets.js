/**
 * relation-targets.js: read the records a piece's relations name, as the
 * record picker's rows (`{ id, title, date, url, ... }`), by record id.
 *
 * Both readers of relations use it: the admin answer (relations-live.js)
 * and the public one (relations-public.js), so the two find a record under
 * the same rule and within the same time.
 *
 * HOW A SOURCE IS READ.
 *
 *   - A live piece (`content`) is read by id, one point read for each id
 *     named: the container is partitioned by id, so a point read is the
 *     cheapest read there is, and a piece names twenty records at most.
 *     Each record read is held to the record picker's own rule for the
 *     source (`accepts`: what a visitor can open), so a draft or a piece
 *     that was taken down is never found. Past POINT_READS_MAX ids (a list
 *     of many pieces in one answer) the source is listed once instead.
 *   - Every other source is listed once with the record picker's own read
 *     (record-sources/list.js readRecordRows). The built-in designs and the
 *     labs are code, so that costs no database read.
 *
 * A read that takes longer than RELATION_READ_MS is given up on: a name is
 * never worth holding an answer for. Nothing is written or logged.
 */
import { readRecordRows } from '../record-sources/list.js';
import { RECORD_READERS } from '../record-sources/readers.js';

/** How long one source's records are waited for. */
export const RELATION_READ_MS = 1500;

/** The most ids of one source that are read one by one; more are read as one list. */
export const POINT_READS_MAX = 20;

/** `work`, or a rejection once `ms` have passed. The timer is cleared either way. */
export function within(ms, work) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('relation read timed out')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** The sources read by id, each with the reader whose rule and row shape they keep. */
const READ_BY_ID = Object.freeze({ content: RECORD_READERS.content });

const byId = (rows) => new Map(rows.map((row) => [String(row.id), row]));

/** The records of one source read one by one, each held to the reader's rule, as rows. */
async function pointRows(store, reader, ids) {
  const docs = await Promise.all(ids.map((id) => store.readDoc(reader.container, id, id)));
  return docs.filter((doc) => doc && reader.accepts(doc)).map((doc) => reader.toRow(doc));
}

/** Whether these ids of this source are to be read one by one. */
const readsById = (store, source, ids) =>
  Object.hasOwn(READ_BY_ID, source) &&
  ids.length <= POINT_READS_MAX &&
  typeof store.readDoc === 'function';

/**
 * The rows of one source for the ids named, by id. Rejects when the source
 * cannot be read or does not answer in time; the caller decides what that
 * means (the admin answer leaves the references bare, the public one leaves
 * them out).
 *
 * @param {{ queryDocs: Function, readDoc?: Function }} store
 * @param {string} source a record source id
 * @param {string[]} ids the record ids named, each once
 * @returns {Promise<Map<string, { id: string, title: string, url: string|null }>>}
 */
export async function rowsOfSource(store, source, ids) {
  const read = readsById(store, source, ids)
    ? pointRows(store, READ_BY_ID[source], ids)
    : readRecordRows(store, source);
  return byId((await within(RELATION_READ_MS, read)) || []);
}
