/**
 * What a piece of content covers: the browser's half (#CON-03).
 *
 * A piece keeps one list, `relations`. Each entry is a reference to a
 * record another place already holds, `{ source, id }`: the design a
 * framework applies, the lab that practises it, the certification that
 * examines it. Nothing of the record is copied. The server names each
 * record from the record itself every time it answers a piece
 * (functions/src/lib/cms/relations-live.js), so an answer's entries look
 * like one of these:
 *
 *   { source, id, title, url, found: true }   the record is there
 *   { source, id, found: false }              it is gone, was taken down,
 *                                             or is a lab that is not open
 *   { source, id }                            the server could not read the
 *                                             source just now, or is older
 *                                             than this build and does not
 *                                             name relations yet
 *
 * The list of sources and the most a piece keeps are a copy of the
 * server's (functions/src/lib/cms/relation-rules.js). relations.test.js
 * fails when the two differ, so change the server's first.
 *
 * `RelationsField` (components/admin/shared/RelationsField.jsx) is the one
 * form field that edits the list.
 */
import { getJSON } from '@/lib/api';
import { recordSourceById } from '@/lib/recordSources';

/** The record sources a relation may name, in the order the picker offers them. */
export const RELATION_SOURCE_IDS = Object.freeze([
  'content',
  'designs',
  'labs',
  'certifications',
  'speaking',
]);

/** The most relations one piece keeps. */
export const RELATIONS_MAX = 20;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** One string for a reference, to compare two by. */
export const relationKey = (ref) => `${ref.source} ${ref.id}`;

/** Whether a value is a reference this build can show: a source on the list and an id. */
const isRelation = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  RELATION_SOURCE_IDS.includes(value.source) &&
  text(value.id) !== '';

/**
 * A piece's `relations` as the server answered them, as a list this build
 * can show: each usable entry once, in the order given. Anything else reads
 * as no relations, so a piece saved before the field existed draws an empty
 * list.
 *
 * @param {unknown} value
 * @returns {Array<{ source: string, id: string, title?: string, url?: string|null, found?: boolean }>}
 */
export function relationsOf(value) {
  const seen = new Map();
  for (const entry of Array.isArray(value) ? value : []) {
    if (isRelation(entry) && !seen.has(relationKey(entry))) seen.set(relationKey(entry), entry);
  }
  return [...seen.values()];
}

/**
 * The list as a save sends it: the two words of each reference and nothing
 * else. A name or a link is never sent, so a server that does not clean the
 * field yet cannot store a copy of one.
 *
 * @param {Array<{ source: string, id: string }>} relations
 * @returns {Array<{ source: string, id: string }>}
 */
export function relationsToSave(relations) {
  return relationsOf(relations).map((ref) => ({ source: ref.source, id: text(ref.id) }));
}

/** A picked row as a relation: the reference, and the name and link the row showed. */
export function relationFromRow(row, source) {
  return { source, id: String(row.id), title: text(row.title), url: row.url || null, found: true };
}

/** What a source is called: its label on the list of record sources, or its id. */
export const relationSourceLabel = (source) => recordSourceById(source)?.label || source;

/**
 * The live pieces that say they cover one record, from
 * `GET cms/records/content?relatedSource=&relatedId=`.
 *
 * A server from before this ignores the two parameters and answers every
 * live piece. The newer server says which record it was asked about
 * (`relatedTo`); when the answer does not, or names another record, this
 * answers `{ supported: false }` and no rows, so a page never shows every
 * live piece as if each named the record.
 *
 * @param {string} source a relation source id
 * @param {string} id the record's id in that source
 * @returns {Promise<{ supported: boolean, rows: Array<{ id: string, title: string, date: string|null, url: string|null }> }>}
 */
export async function loadRelatedPieces(source, id) {
  const query = new URLSearchParams({ relatedSource: source, relatedId: id });
  const body = await getJSON(`cms/records/content?${query}`);
  const echoed = body?.relatedTo;
  const supported = echoed?.source === source && echoed?.id === id;
  return { supported, rows: supported && Array.isArray(body.rows) ? body.rows : [] };
}
