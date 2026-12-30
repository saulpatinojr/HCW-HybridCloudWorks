/**
 * relations-live.js: an answer names each related record as it is called
 * today.
 *
 * A piece stores its relations as bare references, `{ source, id }`
 * (relation-rules.js). When an admin route answers a piece, each reference
 * is given the record's current name and link, read from the record:
 *
 *   { source, id, title, url, found: true }   the record is there
 *   { source, id, found: false }              the source was read and has
 *                                             no such record: it is gone,
 *                                             was taken down, or is a lab
 *                                             that is not open
 *   { source, id }                            the source could not be read
 *                                             in time; nothing is known
 *
 * ONE READ FOR EACH SOURCE, however many pieces of the answer name it, and
 * only for a source the answer names (relation-targets.js: the live pieces
 * named are read by id, twenty at most, and every other source is listed
 * once). A record is held to the record picker's own rule for its source,
 * so it is found here exactly when the picker would offer it. Nothing is
 * written, and nothing of the record is stored.
 *
 * WHICH LISTS. Only a `relations` list on a record, an object with an id of
 * its own, is a piece's list. Every admin answer passes through here
 * (page-links/origin-ref.js), and a `relations` key anywhere else is left
 * exactly as it is. relations-live.test.js also holds the server's source
 * to this: no other code may write or answer a field of that name.
 *
 * WHO SEES WHAT. A person who reached the route sees every relation: each
 * relation source asks for the editor role, the lowest any admin content
 * route asks for (relation-rules.test.js holds that). An agent key (an API
 * key an outside agent uses) sees a relation only when its switch for the
 * Page that owns that source is on. A relation to a source hidden from the
 * key is taken out of the answer before anything is read, so the hidden
 * source is never read for the key and its ids are not shown to it. The key
 * did not ask for the source by name, so nothing is written down for it
 * (record-sources/agent-access.js says why a quiet check is right here).
 *
 * A name on a relation is never worth holding an answer for: a source that
 * fails, or takes longer than RELATION_READ_MS, leaves its references bare.
 * Nothing is logged here.
 */
import { agentSwitchesOn } from '../agent-content/agent-switches.js';
import { isAgentUser } from '../agent-content/keys.js';
import { agentSectionOf } from '../record-sources/sources.js';
import { RELATION_SOURCE_IDS, cleanRelations } from './relation-rules.js';
import { rowsOfSource } from './relation-targets.js';

export { RELATION_READ_MS } from './relation-targets.js';

const isObject = (value) => value !== null && typeof value === 'object';

/**
 * Whether an object is a record that can keep relations: it has an id of
 * its own. Every content record an admin route answers has one. A `relations`
 * key on anything else (an answer's wrapper, a settings block) is not a
 * piece's list and is left exactly as it is.
 */
const isRecord = (holder) => typeof holder.id === 'string' && holder.id !== '';

/**
 * The relation sources this caller may not read: none for a person, and for
 * an agent key every source whose Page's switch is off on the key's own
 * record, and every source that names no switch. One read of the key's
 * record.
 *
 * @param {{ readDoc: Function }} store
 * @param {object} user the signed-in caller, from the guard
 * @returns {Promise<string[]>} source ids
 */
export async function hiddenRelationSources(store, user) {
  if (!isAgentUser(user)) return [];
  const on = await agentSwitchesOn(store, user.agent);
  return RELATION_SOURCE_IDS.filter((id) => !on.includes(agentSectionOf(id)));
}

/** Every `relations` list in `value`, however deep it sits, cleaned and without the hidden sources. */
function collectLists(value, hidden, found = new Map()) {
  if (!isObject(value)) return found;
  if (Array.isArray(value)) {
    for (const entry of value) collectLists(entry, hidden, found);
    return found;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'relations' && Array.isArray(entry) && isRecord(value)) {
      found.set(entry, cleanRelations(entry).filter((ref) => !hidden.includes(ref.source)));
    } else collectLists(entry, hidden, found);
  }
  return found;
}

/** The record ids the cleaned lists name, each once, as source → ids. */
function idsBySource(lists) {
  const named = new Map();
  for (const ref of [...lists.values()].flat()) {
    if (!named.has(ref.source)) named.set(ref.source, new Set());
    named.get(ref.source).add(ref.id);
  }
  return named;
}

/** One source's rows by record id, or null when it could not be read in time. */
async function rowsById(store, source, ids) {
  try {
    return await rowsOfSource(store, source, [...ids]);
  } catch {
    // The references stay bare; an answer is never failed or held for a name.
    return null;
  }
}

/** Each source named, with its rows by id (or null when unread), as source → rows. */
async function currentRows(store, named) {
  const sources = [...named.keys()];
  const read = await Promise.all(sources.map((source) => rowsById(store, source, named.get(source))));
  return new Map(sources.map((source, index) => [source, read[index]]));
}

/** One reference with what its record says now. */
function named(ref, rows) {
  const ofSource = rows.get(ref.source);
  if (!ofSource) return ref;
  const row = ofSource.get(ref.id);
  if (!row) return { ...ref, found: false };
  return { ...ref, title: row.title, url: row.url || null, found: true };
}

/** `value` with each `relations` list replaced by its cleaned, named references. */
function rewritten(value, lists, rows) {
  if (!isObject(value)) return value;
  if (Array.isArray(value)) return value.map((entry) => rewritten(entry, lists, rows));
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    const refs = key === 'relations' ? lists.get(entry) : undefined;
    out[key] = refs ? refs.map((ref) => named(ref, rows)) : rewritten(entry, lists, rows);
  }
  return out;
}

/**
 * Plain JSON data with every `relations` list cleaned, held to what this
 * caller may see, and named from the records. The same value when it holds
 * no such list.
 *
 * @param {{ queryDocs: Function, readDoc: Function }} store
 * @param {object} user the signed-in caller, from the guard
 * @param {unknown} value
 */
export async function withLiveRelations(store, user, value) {
  const lists = collectLists(value, await hiddenRelationSources(store, user));
  if (lists.size === 0) return value;
  return rewritten(value, lists, await currentRows(store, idsBySource(lists)));
}

/**
 * A route answer (`{ status, headers, body }` with a JSON body) with its
 * relations named for this caller. Any other answer, and one that carries
 * no relations, is returned as it is.
 */
export async function answerWithLiveRelations(store, user, response) {
  if (typeof response?.body !== 'string' || !response.body.includes('"relations"')) return response;
  let body;
  try {
    body = JSON.parse(response.body);
  } catch {
    return response;
  }
  const live = await withLiveRelations(store, user, body);
  return live === body ? response : { ...response, body: JSON.stringify(live) };
}
