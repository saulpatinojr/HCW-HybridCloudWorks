/**
 * brain-capture/candidate-store.js — the only door the capture routes have
 * into storage (#2476).
 *
 * It can create a candidate and read a candidate back, and nothing else. It
 * offers no query, no list and no read of any other document, and it refuses
 * an id that is not a candidate's and a document that is not of type
 * `candidate`, so the intake route cannot read a note, a tag or anything
 * else in the brain even by naming its id. A test holds that.
 */
import { RECORDS } from '../brain/model.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { CANDIDATE_ID_PREFIX, CANDIDATE_TYPE } from './candidate.js';

const isCandidateId = (id) => typeof id === 'string' && id.startsWith(CANDIDATE_ID_PREFIX);

/**
 * @param {{ readDoc: Function, createDoc: Function }} store the Cosmos helpers
 * @param {string} ownerId the brain's owner partition (BRAIN_OWNER_OID)
 */
export function createCandidateStore(store, ownerId) {
  if (!ownerId) throw new Error('createCandidateStore: the brain owner is not configured');
  /** The stored candidate, or null. Never any other kind of document. */
  const read = async (id) => {
    if (!isCandidateId(id)) return null;
    const doc = await store.readDoc(RECORDS, id, ownerId);
    if (!doc || doc.type !== CANDIDATE_TYPE || doc.id !== id) return null;
    return doc;
  };
  return Object.freeze({
    read,
    /**
     * Store a new candidate. `{ created: true }` the first time;
     * `{ created: false, doc }` when the same receipt is already stored (a
     * retry), so the second call writes nothing.
     */
    async create(doc) {
      if (!isCandidateId(doc?.id) || doc.type !== CANDIDATE_TYPE)
        throw new Error('createCandidateStore: only candidates may be written here');
      try {
        await store.createDoc(RECORDS, { ...doc, ownerId });
        return { created: true, doc };
      } catch (error) {
        if (!isAlreadyExists(error)) throw error;
        const existing = await read(doc.id);
        if (!existing) throw error;
        return { created: false, doc: existing };
      }
    },
  });
}
