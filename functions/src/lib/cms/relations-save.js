/**
 * relations-save.js: the list of relations a save or a create stores.
 *
 * The shape of each reference is checked in relation-rules.js. This file
 * adds what needs to know who is saving and which piece. It has two ways
 * in: `relationsForCreate` and `relationsForUpdate`.
 *
 *   1. A piece cannot name itself.
 *   2. An agent key (an API key an outside agent uses) may name only the
 *      sources its switches open. A reference to any other source is
 *      refused, with the same denial row a refused record list leaves
 *      (record-sources/agent-access.js). The key named the source itself,
 *      so this is a refusal and it is written down.
 *   3. An agent key never sees the relations to a source hidden from it
 *      (relations-live.js takes them out of every answer). So its save,
 *      which sends the whole list it was shown, would silently remove them.
 *      They are kept: what is stored for the hidden sources is carried over
 *      into what the key saves. A person's save is the whole list, as sent.
 *   4. HOW MANY. A save may leave RELATIONS_MAX references that the caller
 *      can see. That limit is counted over what the caller sent and never
 *      over what is hidden from it, so a key cannot learn how many hidden
 *      relations a piece has by filling the list until it is refused. The
 *      hidden ones are kept beside them, and the whole stored list is held
 *      to RELATIONS_STORED_MAX. A key that reaches that ceiling is told the
 *      piece holds as many as it can, and nothing more.
 *   5. A SAVE OF THE LIST IS GUARDED. The list to store is worked out from
 *      the piece as it was read (rule 3 reads the stored list). So the
 *      write carries the version that was read (`_etag`, as `ifMatch`), and
 *      a piece that changed in between is refused with a 409 and written
 *      nowhere. Only a save that names `relations` is guarded; every other
 *      save is written as before.
 *
 * Nothing of a record is read here: whether a reference names a record that
 * exists is answered when the piece is read (relations-live.js), so a save
 * costs no read of the sources.
 */
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { agentKeyIsRefused } from '../record-sources/agent-access.js';
import {
  RELATIONS_MAX,
  RELATIONS_STORED_MAX,
  checkRelations,
  cleanRelations,
  relationKey,
} from './relation-rules.js';
import { hiddenRelationSources } from './relations-live.js';

/** What a save that names too many records is told. */
const TOO_MANY = `A piece may name at most ${RELATIONS_MAX} related records.`;

/** What a save is told when the piece cannot hold another reference at all. */
const PIECE_FULL = 'This piece holds as many related records as it can.';

/** What an agent key is told when it names a source its switches do not open. */
export const RELATION_SOURCE_REFUSED = 'This key may not name a record from that source.';

/** What a save of the list is told when the piece changed after it was read. */
export const RELATIONS_CHANGED =
  'The related records changed since they were read. Read the piece again, then make the change again.';

const refusal = (status, error) => ({ refusal: { status, error } });

/** The references a piece stores for the sources hidden from this caller. */
const keptFor = (stored, hidden) =>
  cleanRelations(stored).filter((ref) => hidden.includes(ref.source));

/** `refs` without the piece's own reference, so a piece never names itself. */
const withoutSelf = (refs, ownId) =>
  refs.filter((ref) => !(ref.source === 'content' && ownId && ref.id === String(ownId)));

/** Two lists as one, each reference once, the first list's order first. */
function joined(first, second) {
  const byKey = new Map([...first, ...second].map((ref) => [relationKey(ref), ref]));
  return [...byKey.values()];
}

/** The refusal for a list of this size, or null: what the caller can see first, then the whole. */
function sizeRefusal(visible, whole) {
  if (visible.length > RELATIONS_MAX) return refusal(400, TOO_MANY);
  return whole.length > RELATIONS_STORED_MAX ? refusal(400, PIECE_FULL) : null;
}

/**
 * The relations to store: `{ value }`, or `{ refusal: { status, error } }`.
 * `raw` is the value as sent (null clears the list); `stored` is the
 * piece's stored list and `ownId` its id, both absent on a create.
 */
async function listToStore(deps, { user, raw, stored = null, ownId = null, where }) {
  const checked = raw === null ? { value: [] } : checkRelations(raw);
  if (checked.error) return refusal(400, checked.error);
  const hidden = await hiddenRelationSources(deps.store, user);
  const asked = withoutSelf(checked.value, ownId);
  const notAllowed = asked.find((ref) => hidden.includes(ref.source));
  if (notAllowed) {
    // Writes the denial row; the answer is already decided.
    await agentKeyIsRefused(deps, user, notAllowed.source, where);
    return refusal(403, RELATION_SOURCE_REFUSED);
  }
  const value = joined(asked, keptFor(stored, hidden));
  return sizeRefusal(asked, value) || { value };
}

/**
 * A create's step: the new piece's data with its `relations` checked, as
 * `{ data }`, or `{ refusal: { status, error } }`. Data that names no
 * `relations` is passed through as it is.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ user: object, data: object, where: { method: string, route: string } }} args
 */
export async function relationsForCreate(deps, { user, data, where }) {
  if (!Object.hasOwn(data, 'relations')) return { data };
  const checked = await listToStore(deps, { user, raw: data.relations, where });
  return checked.refusal ? checked : { data: { ...data, relations: checked.value } };
}

/** The extra arguments of the piece's write: the version that was read, when the read gave one. */
const guardFor = (currentData) => (currentData._etag ? [{ ifMatch: currentData._etag }] : []);

/**
 * A save's step, for a save that has just read its piece. `target` is what
 * the read answered, `{ currentData }` or `{ error }`; a target that is
 * already a refusal is passed through. The answer is the target with
 * `writeArgs`, the extra arguments the piece's write is to carry:
 *
 *   - a save that does not name `relations`: none, so it is written exactly
 *     as before;
 *   - a save that names it: the list to store is written onto `updates`,
 *     and `writeArgs` holds the version that was read (rule 5 above).
 *
 * Or `{ error }`, built by `refuse(status, sentence)` in the route's own
 * shape, when the list may not be stored.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ target: { currentData?: object, error?: object }, refuse: (status: number, error: string) => object, user: object, updates: object, ownId: string, where: { method: string, route: string } }} args
 */
export async function relationsForUpdate(deps, { target, refuse, user, updates, ownId, where }) {
  if (target.error || !Object.hasOwn(updates, 'relations')) return { ...target, writeArgs: [] };
  const { currentData } = target;
  const checked = await listToStore(deps, {
    user,
    raw: updates.relations,
    stored: currentData.relations,
    ownId,
    where,
  });
  if (checked.refusal) return { error: refuse(checked.refusal.status, checked.refusal.error) };
  updates.relations = checked.value;
  return { ...target, writeArgs: guardFor(currentData) };
}

/** Thrown when the guarded write lost its race: the piece changed after it was read, and nothing was written. */
export class RelationsChangedError extends Error {}

/**
 * The piece's write, with the extra arguments `relationsForUpdate` answered.
 * With none it is the write it always was. With the version that was read,
 * a piece that changed in between is refused by the database (HTTP 412),
 * and that is thrown as RelationsChangedError so the route can tell it from
 * any other failure. A 412 on a write that carried no version is not this
 * guard's, and is thrown as it came.
 *
 * @param {{ patchDoc: Function }} store
 * @param {string} contentId
 * @param {object} patch the fields to write
 * @param {Array<{ ifMatch: string }>} writeArgs
 */
export async function writePiece(store, contentId, patch, writeArgs) {
  try {
    return await store.patchDoc('content', contentId, patch, ...writeArgs);
  } catch (error) {
    if (writeArgs.length > 0 && isPreconditionFailed(error)) throw new RelationsChangedError();
    throw error;
  }
}

/**
 * The answer to a save that failed: `refuse(409, RELATIONS_CHANGED)` when
 * the guarded write lost its race, otherwise whatever `otherwise()` answers.
 *
 * @param {unknown} error what the save threw
 * @param {(status: number, error: string) => object} refuse
 * @param {() => object} otherwise
 */
export const failedSaveAnswer = (error, refuse, otherwise) =>
  error instanceof RelationsChangedError ? refuse(409, RELATIONS_CHANGED) : otherwise();
