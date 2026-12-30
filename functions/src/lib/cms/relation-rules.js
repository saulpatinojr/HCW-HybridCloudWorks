/**
 * relation-rules.js: what a piece of content may say it covers.
 *
 * A piece keeps one list, `relations`. Each entry is a reference to a record
 * that another place already holds: `{ source, id }`, where `source` is a
 * record source (record-sources/sources.js) and `id` is the record's id
 * there. A framework article can name the design it applies, the lab that
 * practises it and the certification that examines it.
 *
 * NOTHING OF THE RECORD IS COPIED. Only the two words of the reference are
 * stored. The record's name and link are read from the record each time an
 * answer is given (relations-live.js), so a renamed design or a lab that
 * moved is right everywhere at once. That is the rule "a record is kept
 * once; another Page links to it and reads it live" (.claude/CLAUDE.md,
 * "How the admin Pages connect").
 *
 * WHICH SOURCES. RELATION_SOURCE_IDS below. A stored recording is not one:
 * it is private and has no page of its own. A source is added here and in
 * the browser's copy (frontend/src/lib/relations.js); relations.test.js
 * there fails when the two differ.
 *
 * This file imports nothing, on purpose. The save's validator loads it
 * (content-update-validation.js), and the website's tests and the build
 * scripts' tests load that validator; anything imported here would have to
 * be on their lists of files to watch. relation-rules.test.js holds each
 * name below to the list of record sources instead.
 */

/** The record sources a relation may name, in the order the picker offers them. */
export const RELATION_SOURCE_IDS = Object.freeze([
  'content',
  'designs',
  'labs',
  'certifications',
  'speaking',
]);

/** The most relations one caller's save may leave on a piece, counting what that caller can see. */
export const RELATIONS_MAX = 20;

/**
 * The most references a piece ever stores. A person's save is held to
 * RELATIONS_MAX. An agent key's save is held to RELATIONS_MAX over the
 * references the key can see, and the ones hidden from it are kept beside
 * them (relations-save.js), so a piece can hold more than RELATIONS_MAX only
 * by references some caller could not see. This is the ceiling on that: a
 * save that would leave more is refused, and a read answers no more.
 */
export const RELATIONS_STORED_MAX = 2 * RELATIONS_MAX;

/** The most entries a save may send before they are cleaned; a longer list is refused unread. */
export const RELATIONS_SENT_MAX = 100;

/** The longest record id a reference keeps. */
export const RELATION_ID_MAX_CHARS = 200;

/**
 * A record id: text with no space, no control character and none of the
 * four characters the database refuses in an id (`/`, `\`, `?`, `#`).
 */
const RECORD_ID = /^[^\s/\\?#\u0000-\u001f]+$/;

const isRelationSource = (source) => RELATION_SOURCE_IDS.includes(source);

/** A value as a record id, or '' when it is not one. */
function recordIdOf(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  return id.length <= RELATION_ID_MAX_CHARS && RECORD_ID.test(id) ? id : '';
}

/**
 * One reference, or null when it is not well formed: not an object, a
 * source that is not on the list above, or an id that is not a record id.
 * Whatever else the value carried (a name, a link) is left out, so nothing
 * of the record is ever stored.
 *
 * @param {unknown} value
 * @returns {{ source: string, id: string }|null}
 */
export function cleanRelationRef(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = recordIdOf(value.id);
  return id && isRelationSource(value.source) ? { source: value.source, id } : null;
}

/** One string for a reference, to compare two by. A source id holds no space, so the pair cannot be read two ways. */
export const relationKey = (ref) => `${ref.source} ${ref.id}`;

/** Each well-formed reference of a list, once, in the order given. */
function wellFormed(list) {
  const kept = new Map();
  for (const entry of list) {
    const ref = cleanRelationRef(entry);
    if (ref && !kept.has(relationKey(ref))) kept.set(relationKey(ref), ref);
  }
  return [...kept.values()];
}

/**
 * A stored or sent list as clean references, for a READ: each well-formed
 * reference once, RELATIONS_STORED_MAX at most. Anything that is not a list
 * reads as no relations. A read never fails on what is stored.
 *
 * @param {unknown} value
 * @returns {Array<{ source: string, id: string }>}
 */
export function cleanRelations(value) {
  return Array.isArray(value) ? wellFormed(value).slice(0, RELATIONS_STORED_MAX) : [];
}

/**
 * A sent list for a SAVE: `{ value }`, the clean references, or `{ error }`
 * with a sentence for the caller. Entries that are not well formed are left
 * out, and a reference named twice is kept once. Refused: a value that is
 * not a list, a list too long to read, and more than RELATIONS_MAX
 * references once cleaned (a save is never cut short without saying so).
 *
 * @param {unknown} value
 * @returns {{ value: Array<{ source: string, id: string }> }|{ error: string }}
 */
export function checkRelations(value) {
  if (!Array.isArray(value)) return { error: 'relations must be a list of references' };
  if (value.length > RELATIONS_SENT_MAX) {
    return { error: `relations may carry at most ${RELATIONS_SENT_MAX} entries` };
  }
  const refs = wellFormed(value);
  if (refs.length > RELATIONS_MAX) {
    return { error: `a piece may name at most ${RELATIONS_MAX} related records` };
  }
  return { value: refs };
}
