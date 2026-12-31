/**
 * brain-capture/same-words.js — the record that remembers which note the
 * words of a capture went to (#2476, Part A, slice one, step 2), so the same
 * words from any source join that note and never make a second one.
 *
 * There is one record for each set of words, named by their hash (`wordsHash`)
 * (`capturehash_…`, type `capture-index`) in the owner's partition. A capture
 * claims it before it writes its note. The next capture with the same words
 * finds the record and joins the note it names. When that note is not there
 * yet, the job waits, because the first capture may be half-way through; but
 * only for CLAIM_HOLDS_MS. A first capture whose job died must not hold up
 * every later capture with its words, so after that the next one takes over.
 */
import { RECORDS, digest } from '../brain/model.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { CANDIDATE_ID_PREFIX, CANDIDATE_TYPE } from './candidate.js';
import { classifyCandidate } from './classify.js';
import { hasReceipt } from './note-writer.js';

export const HASH_INDEX_PREFIX = 'capturehash_';
export const HASH_INDEX_TYPE = 'capture-index';

/** How long a claim whose note is not there yet is waited for. A routing job has two minutes, so thirty is well past its end. */
export const CLAIM_HOLDS_MS = 30 * 60 * 1000;

/** Thrown when another capture with the same words is half-way through; the job tries again later. */
export class RouteLaterError extends Error {
  constructor() {
    super('Another capture with the same words is being routed.');
    this.code = 'ROUTE_LATER';
  }
}

export const hashIndexId = (hash) => `${HASH_INDEX_PREFIX}${String(hash).slice(0, 40)}`;

/**
 * What makes two captures the same: their text. When the text alone is too
 * weak to be admitted, its address counts too. "Saved for later" with two
 * different links is two things: what they are about comes from the address or
 * from the page, never from those words. This never looks at whether a page
 * was read, so a retry finds the same record.
 */
export function wordsHash({ text, url, contentHash }) {
  return url && classifyCandidate({ text }).outcome !== 'admit' ? digest(`${contentHash}\n${url}`) : contentHash;
}

/** A stored capture, or null: never any other kind of document. */
export async function readCandidate({ store, ownerId }, id) {
  if (typeof id !== 'string' || !id.startsWith(CANDIDATE_ID_PREFIX)) return null;
  const doc = await store.readDoc(RECORDS, id, ownerId);
  return doc?.type === CANDIDATE_TYPE ? doc : null;
}

/** A note, or null: never a topic, a project or a conflict copy. */
export async function readNote({ notes }, id) {
  const note = id ? await notes.repo.read(id) : null;
  return note?.type === 'note' ? note : null;
}

/**
 * The record that holds these words, or null. Before the address counted
 * (`wordsHash`), a saved link's record was named by its text alone. When the
 * new name has no record, that older one is used, but only if its note has this
 * very link: the same text was once shared by different links.
 */
async function recordOf(deps, doc) {
  const read = (hash) => deps.store.readDoc(RECORDS, hashIndexId(hash), deps.ownerId);
  const hash = wordsHash(doc);
  const record = await read(hash);
  if (record || hash === doc.contentHash) return record;
  const older = await read(doc.contentHash);
  const note = await readNote(deps, older?.noteId);
  return note?.urls?.includes(doc.url) ? older : null;
}

/** What an older record knows, for the record written under the new name. */
const carriedOver = ({ noteId, candidateId, createdAt, claimedAt }) => ({ noteId, candidateId, createdAt, claimedAt: claimedAt || createdAt });

/** Claim the words for this capture's note; answers the record that holds them (this one, or one written first). */
export async function claimWords(deps, doc, noteId) {
  const { store, ownerId, now } = deps;
  const at = now().toISOString();
  const hash = wordsHash(doc);
  const older = hash === doc.contentHash ? null : await recordOf(deps, doc);
  const record = {
    id: hashIndexId(hash),
    ownerId,
    type: HASH_INDEX_TYPE,
    contentHash: hash,
    noteId,
    candidateId: doc.id,
    createdAt: at,
    claimedAt: at,
    ...(older && carriedOver(older)),
  };
  try {
    await store.createDoc(RECORDS, record);
    if (!older) return record;
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
  }
  // Read back with its version, so the caller can move the words to another note.
  const found = await store.readDoc(RECORDS, record.id, ownerId);
  if (!found) throw new RouteLaterError();
  return found;
}

/** The note this capture was saved on by an earlier try, or null. Writes nothing. */
export async function noteItIsOn(deps, doc) {
  const record = await recordOf(deps, doc);
  const note = await readNote(deps, record?.noteId);
  return note && hasReceipt(note, doc) ? note : null;
}

/** Move the words to this capture's note, over the version read; a lost race means try again later. */
export async function takeWords({ store, ownerId, now }, record, doc, noteId) {
  try {
    await store.replaceDocIfMatch(
      RECORDS,
      { ...record, noteId, candidateId: doc.id, claimedAt: now().toISOString() },
      { partitionKey: ownerId },
    );
  } catch (error) {
    if (isPreconditionFailed(error)) throw new RouteLaterError();
    throw error;
  }
}

/** Remember that this capture's words are on a note now, unless they already are on another. */
export async function rememberWords(deps, doc, noteId) {
  const record = await claimWords(deps, doc, noteId);
  if (!record.noteId) await takeWords(deps, record, doc, noteId);
}

/** True while the note a claim names may still be on its way. */
function mayStillCome(record, first, now) {
  if (first?.status === 'dropped') return false;
  const claimedAt = Date.parse(record.claimedAt || record.createdAt || '');
  // A held capture writes no note, unless the owner is making it one: then it claimed the words after it was held.
  if (first?.status === 'proposed' && !(claimedAt > Date.parse(first.decision?.decidedAt))) return false;
  return Number.isFinite(claimedAt) && now().getTime() - claimedAt < CLAIM_HOLDS_MS;
}

/**
 * The note these words are already on, or null when this capture's own note
 * takes over: the words were only held before, the owner erased the note, or
 * the first capture never finished. The first capture is read before the
 * note, so a note saved between the two reads is seen.
 *
 * @throws {RouteLaterError} while the first capture's note may still come
 */
export async function noteWithTheseWords(deps, record) {
  if (!record.noteId) return null;
  const first = await readCandidate(deps, record.candidateId);
  const note = await readNote(deps, record.noteId);
  if (!note && mayStillCome(record, first, deps.now)) throw new RouteLaterError();
  return note;
}
