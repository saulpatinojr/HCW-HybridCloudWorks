/**
 * relations-save.js: the list of relations a save or a create stores.
 *
 * The shape of each reference is checked in relation-rules.js. This file
 * adds the three things that need to know who is saving and which piece:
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
 *
 * Nothing of a record is read here: whether a reference names a record that
 * exists is answered when the piece is read (relations-live.js), so a save
 * costs no read of the sources.
 */
import { agentKeyIsRefused } from '../record-sources/agent-access.js';
import { RELATIONS_MAX, checkRelations, cleanRelations, relationKey } from './relation-rules.js';
import { hiddenRelationSources } from './relations-live.js';

/** What a save that names too many records is told. */
const TOO_MANY = `A piece may name at most ${RELATIONS_MAX} related records.`;

/** What an agent key is told when it names a source its switches do not open. */
export const RELATION_SOURCE_REFUSED = 'This key may not name a record from that source.';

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

/**
 * The relations to store, for a save or a create that names the field.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {object} args
 * @param {object} args.user the signed-in caller, from the guard
 * @param {Array<{ source: string, id: string }>|null} args.sent the references the request carries, already checked (relation-rules.js checkRelations), or null to clear the list
 * @param {unknown} [args.stored] the piece's stored `relations`; none on a create
 * @param {string|null} [args.ownId] the piece's own id; none on a create
 * @param {{ method: string, route: string }} args.where the route as its template, for a denial row
 * @returns {Promise<{ value: Array<{ source: string, id: string }> }|{ refusal: { status: number, error: string } }>}
 */
export async function relationsToStore(deps, { user, sent, stored = null, ownId = null, where }) {
  const hidden = await hiddenRelationSources(deps.store, user);
  const asked = withoutSelf(sent || [], ownId);
  const notAllowed = asked.find((ref) => hidden.includes(ref.source));
  if (notAllowed) {
    // Writes the denial row; the answer is already decided.
    await agentKeyIsRefused(deps, user, notAllowed.source, where);
    return refusal(403, RELATION_SOURCE_REFUSED);
  }
  const value = joined(asked, keptFor(stored, hidden));
  return value.length > RELATIONS_MAX ? refusal(400, TOO_MANY) : { value };
}

/**
 * The same for a request whose `relations` has not been checked yet (a
 * create): the shape first (relation-rules.js checkRelations), then the
 * rules above. `raw` is the value as sent; null clears the list.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ user: object, raw: unknown, stored?: unknown, ownId?: string|null, where: { method: string, route: string } }} args
 */
export async function relationsFromRequest(deps, { raw, ...rest }) {
  const checked = raw === null ? { value: null } : checkRelations(raw);
  if (checked.error) return refusal(400, checked.error);
  return relationsToStore(deps, { ...rest, sent: checked.value });
}

/**
 * A save's step for what the piece covers: when the updates name
 * `relations`, the list to store is written onto them. Answers the refusal
 * (`{ status, error }`) when the list may not be stored, otherwise null,
 * also for a save that does not name the field.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ user: object, updates: object, stored?: unknown, ownId: string, where: { method: string, route: string } }} args
 * @returns {Promise<{ status: number, error: string }|null>}
 */
export async function relationsSaveRefusal(deps, { updates, ...rest }) {
  if (!Object.hasOwn(updates, 'relations')) return null;
  const checked = await relationsToStore(deps, { ...rest, sent: updates.relations });
  if (checked.refusal) return checked.refusal;
  updates.relations = checked.value;
  return null;
}

/**
 * A create's step for the same: the new piece's data with its `relations`
 * checked, as `{ data }`, or `{ refusal: { status, error } }`. Data that
 * names no `relations` is passed through as it is.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ user: object, data: object, where: { method: string, route: string } }} args
 */
export async function withCheckedRelations(deps, { data, ...rest }) {
  if (!Object.hasOwn(data, 'relations')) return { data };
  const checked = await relationsFromRequest(deps, { ...rest, raw: data.relations });
  return checked.refusal ? checked : { data: { ...data, relations: checked.value } };
}

/**
 * The same step for a save that has just read its piece: `target` is what
 * the read answered, `{ currentData }` or `{ error }`. A target that is
 * already a refusal is passed through. Otherwise the relations are checked
 * against the stored piece, and the target is answered as it was, or as
 * `{ error }` built by `refuse(status, sentence)` in the route's own shape.
 *
 * @param {{ store: { readDoc: Function }, auditDenial?: ((entry: object) => unknown)|null }} deps
 * @param {{ target: { currentData?: object, error?: object }, refuse: (status: number, error: string) => object, user: object, updates: object, ownId: string, where: { method: string, route: string } }} args
 */
export async function saveTargetWithRelations(deps, { target, refuse, ...rest }) {
  if (target.error) return target;
  const refused = await relationsSaveRefusal(deps, { ...rest, stored: target.currentData.relations });
  return refused ? { error: refuse(refused.status, refused.error) } : target;
}
