/**
 * bee/marks.js — what the site remembers about Bee between runs (ADR 0058):
 * the collector's place, the owner's hold words, and one mark for each item
 * that was decided. A mark holds an id and a decision, never any words.
 */
import { RECORDS } from '../brain/model.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { markIdOf } from './notes.js';

export const STATE_ID = 'bee-state';
export const SETTINGS_ID = 'bee-settings';
/** Decisions only the owner makes. Nothing comes in again after one. */
const OWNER_DECIDED = ['dismissed', 'erased'];
export const ownerDecided = (old) => OWNER_DECIDED.includes(old?.decision);

export const holdWordsOf = async (repo) => (await repo.read(SETTINGS_ID))?.holdWords ?? [];

/**
 * Remember what was decided about a Bee item: its id, never its words. The
 * mark is written over `old`, the one the decision was made from, and answers
 * false when another decision got there first.
 */
export async function mark(repo, kind, sourceId, decision, { old = null, ...fields } = {}) {
  const next = {
    id: markIdOf(kind, sourceId),
    ownerId: repo.ownerId,
    type: 'bee-mark',
    kind,
    sourceId,
    decision,
    at: new Date().toISOString(),
    ...fields,
  };
  try {
    if (old) await repo.store.replaceDocIfMatch(RECORDS, { ...next, _etag: old._etag }, { partitionKey: repo.ownerId });
    else await repo.store.createDoc(RECORDS, next);
    return true;
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
}
