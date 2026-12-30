/**
 * relations-backlinks.js: the other direction of a relation. Given one
 * record (a design, a lab, a certification, a talk, a live piece), which
 * published pieces say they cover it?
 *
 * A piece keeps its relations on itself (relation-rules.js). Nothing is
 * kept on the record that is named, so this is a read of the pieces: one
 * query over the live pieces whose list holds the reference.
 *
 * ONLY WHAT VISITORS CAN OPEN. The query is the live-content query the
 * record picker lists with (ambassador/import-readers.js), and each row is
 * held to the public site's own rule again after the read, so a draft or a
 * piece that was taken down is never an answer. A row is the picker's own
 * row for a live piece: its title, the day it was published, its address
 * and its provider. That is what a public page may show, so the same read
 * can serve one later.
 *
 * At most 500 pieces are read, in no promised order, and sorted newest
 * first here; no record is named by that many pieces today.
 */
import { LIVE_CONTENT_RELATED_QUERY } from '../ambassador/import-readers.js';
import { RECORD_READERS } from '../record-sources/readers.js';
import { cleanRelationRef, cleanRelations, relationKey } from './relation-rules.js';

/** Newest first; a row with no date sorts last. */
const newestFirst = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));

/** Whether a stored piece's own list holds the reference. */
const names = (doc, ref) =>
  cleanRelations(doc?.relations).some((entry) => relationKey(entry) === relationKey(ref));

/**
 * The published pieces that name a record, newest first, or null when the
 * reference is not well formed.
 *
 * @param {{ queryDocs: Function }} store
 * @param {unknown} reference `{ source, id }`
 * @returns {Promise<Array<{ id: string, title: string, date: string|null, url: string|null, technology: string }>|null>}
 */
export async function piecesRelatedTo(store, reference) {
  const ref = cleanRelationRef(reference);
  if (!ref) return null;
  const reader = RECORD_READERS.content;
  const docs = await store.queryDocs(reader.container, LIVE_CONTENT_RELATED_QUERY, [
    { name: '@ref', value: ref },
  ]);
  return (docs || [])
    .filter((doc) => reader.accepts(doc) && names(doc, ref))
    .map((doc) => reader.toRow(doc))
    .sort(newestFirst);
}
