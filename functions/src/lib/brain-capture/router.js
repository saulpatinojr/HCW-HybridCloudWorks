/**
 * brain-capture/router.js — what happens to a capture after an agent key
 * sends it (#2476, Part A, slice one, step 2).
 *
 * The router runs as a platform job (route-job.js), never in the agent's
 * request. For one capture still `received` it:
 *
 *   1. **Stops if the owner paused it.** The kill switch is one record in
 *      the brain's own store (`capture-router`, `paused: true`). A paused
 *      router leaves every capture `received`; nothing is lost.
 *   2. **Classifies** (classify.js) and applies the owner's three outcomes:
 *      admit as a private note, hold as proposed, or drop.
 *   3. **Checks for a repeat before writing.** Only a capture strong enough
 *      to be admitted on its own is ever added to a note. Then a capture
 *      from the same key and source id as an admitted one is added to that
 *      note, and the same words as an admitted note (from any source) add a
 *      "seen again" line to it. A repeat is never a second note: when the
 *      first note is still being written, the job tries again later. A weak
 *      repeat is held beside the note; a repeat of a held capture is held
 *      and points at the first. An archived or full note is never written
 *      to; the capture is held for the owner instead.
 *   4. **Records the decision on the capture**, with the rules' version,
 *      the tags and the words that led to them, and a history line, under
 *      the version it read (a conditional write), so two deliveries of the
 *      same job decide once.
 *
 * It never publishes anything and never writes to a public store: the only
 * notes it writes go through the Second Brain's own repository
 * (note-writer.js), which keeps every note private to the owner.
 *
 * Dropped captures keep their text so the owner can rescue one (`rescue`):
 * a rescued capture is held as proposed for the owner, never admitted
 * straight away. How long a dropped capture is kept is still the owner's
 * decision (#2476); nothing deletes one yet.
 */
import { BrainError, RECORDS, digest } from '../brain/model.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { CANDIDATE_ID_PREFIX, CANDIDATE_TYPE, DECISION_REASONS } from './candidate.js';
import { classifyCandidate } from './classify.js';
import { NoteFullError, admitCapture, appendCapture } from './note-writer.js';

/** Thrown when another capture with the same words is half-way through; the job tries again later. */
export class RouteLaterError extends Error {
  constructor() {
    super('Another capture with the same words is being routed.');
    this.code = 'ROUTE_LATER';
  }
}

/** A note save that will never succeed as it is (too big, a field the note rules refuse): hold the capture, do not retry. */
const isPermanentNoteRefusal = (error) =>
  error instanceof NoteFullError || (error instanceof BrainError && [400, 413].includes(Number(error.status)));

const hasReceipt = (note, doc) => (note.properties?.capture?.receipts || []).includes(doc.receiptId);

/** The kill switch's record, in the owner's partition of the brain's store. */
export const ROUTER_SETTINGS_ID = 'capture-router';

/** The record that remembers where a capture's words first went, by their hash. */
export const HASH_INDEX_PREFIX = 'capturehash_';
export const HASH_INDEX_TYPE = 'capture-index';

/** The most history lines kept on one capture. */
export const MAX_HISTORY = 20;

export const hashIndexId = (hash) => `${HASH_INDEX_PREFIX}${String(hash).slice(0, 40)}`;

/** The note a key's source id goes to: the same source always lands on the same note, so a race cannot make twins. */
export const sourceNoteId = (agentId, sourceId) => `capture-${digest(`${agentId}\n${sourceId}`).slice(0, 40)}`;

const OUTCOME_STATUS = Object.freeze({ admit: 'admitted', propose: 'proposed', drop: 'dropped' });

/**
 * @param {object} deps
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }} deps.store
 * @param {object} deps.repo the Second Brain repository (brain/repository.js), for notes
 * @param {{ indexItem: Function }} deps.sources the brain's search index (brain/sources.js)
 * @param {string} deps.ownerId the brain's owner partition
 * @param {() => Date} [deps.now]
 */
export function createCaptureRouter({ store, repo, sources, ownerId, now = () => new Date() }) {
  if (!ownerId) throw new Error('createCaptureRouter: the brain owner is not configured');
  const read = (id) => store.readDoc(RECORDS, id, ownerId);
  const notes = { repo, sources };

  async function readCandidate(id) {
    if (typeof id !== 'string' || !id.startsWith(CANDIDATE_ID_PREFIX)) return null;
    const doc = await read(id);
    return doc?.type === CANDIDATE_TYPE ? doc : null;
  }

  const readNote = async (id) => {
    const note = id ? await repo.read(id) : null;
    return note?.type === 'note' ? note : null;
  };

  /** Claim the hash's record for this capture; answers the record that holds it (this one, or one written first). */
  async function claimHash(doc, noteId) {
    const record = {
      id: hashIndexId(doc.contentHash),
      ownerId,
      type: HASH_INDEX_TYPE,
      contentHash: doc.contentHash,
      noteId: noteId || null,
      candidateId: doc.id,
      createdAt: now().toISOString(),
    };
    try {
      await store.createDoc(RECORDS, record);
      return record;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
      const found = await read(record.id);
      if (!found) throw new RouteLaterError();
      return found;
    }
  }

  /** Move the hash's record to this capture's note, over the version read; a lost race means try again later. */
  async function takeHash(index, doc, noteId) {
    try {
      await store.replaceDocIfMatch(RECORDS, { ...index, noteId, candidateId: doc.id }, { partitionKey: ownerId });
    } catch (error) {
      if (isPreconditionFailed(error)) throw new RouteLaterError();
      throw error;
    }
  }

  /** Held for the owner beside a note it might belong to; never admitted. */
  const hold = (reading, relatedNoteId) => ({
    ...reading,
    outcome: 'propose',
    reason: reading.outcome === 'admit' ? 'held-for-owner' : reading.reason,
    relatedNoteId,
  });

  /** A capture already on its note (a job that stopped after the save and before the decision): record what that save was. */
  const replayed = (note, doc, reading) => {
    const capture = note.properties?.capture || {};
    const first = (capture.receipts || [])[0] === doc.receiptId;
    return {
      ...reading,
      outcome: 'admit',
      reason: first ? 'fits-existing-tag' : 'duplicate-appended',
      tags: first && Array.isArray(capture.tags) ? capture.tags : reading.tags,
      noteId: note.id,
    };
  };

  /**
   * Add a strong capture to a note. An archived note, a full note or a
   * capture the note's rules refuse is held for the owner instead.
   */
  async function addTo(note, doc, reading, { sameText, reason }) {
    if (note.archived) return hold(reading, note.id);
    try {
      await appendCapture(notes, note, doc, { sameText, now });
    } catch (error) {
      if (isPermanentNoteRefusal(error)) return hold(reading, note.id);
      throw error;
    }
    return { ...reading, reason, noteId: note.id };
  }

  /**
   * The decision for one capture, writing a note when it is admitted. It
   * reads the capture first: only a capture strong enough to be admitted on
   * its own is ever added to a note, so a repeat cannot carry weak or useless
   * text into the brain.
   */
  async function decide(doc) {
    const reading = classifyCandidate(doc);
    const ownNoteId = sourceNoteId(doc.agent, doc.sourceId);
    const sourceNote = await readNote(ownNoteId);
    if (sourceNote && hasReceipt(sourceNote, doc)) return replayed(sourceNote, doc, reading);
    if (reading.outcome === 'drop') return reading;
    if (sourceNote) {
      if (reading.outcome !== 'admit') return hold(reading, sourceNote.id);
      return addTo(sourceNote, doc, reading, { sameText: false, reason: 'duplicate-appended' });
    }
    if (reading.outcome === 'propose') {
      const claimed = await claimHash(doc, null);
      return claimed.candidateId !== doc.id ? { ...reading, recurrenceOf: claimed.candidateId } : reading;
    }
    // Strong enough to admit. The same words may already be a note.
    const claimed = await claimHash(doc, ownNoteId);
    if (claimed.candidateId !== doc.id) {
      const first = await readNote(claimed.noteId);
      if (first && hasReceipt(first, doc)) return replayed(first, doc, reading);
      // Answered as an ordinary admit, so a key learns nothing of what another key sent.
      if (first) return addTo(first, doc, reading, { sameText: true, reason: 'fits-existing-tag' });
      if (claimed.noteId) {
        // The first capture's note is still being written: try again later rather than make a second note.
        const owner = await readCandidate(claimed.candidateId);
        if (!owner || owner.status === 'received') throw new RouteLaterError();
      }
      // The words were only held, or the owner removed their note: this capture's note takes over.
      await takeHash(claimed, doc, ownNoteId);
    }
    try {
      await admitCapture(notes, ownNoteId, doc, reading, { now });
    } catch (error) {
      if (isPermanentNoteRefusal(error)) return hold(reading, null);
      throw error;
    }
    return { ...reading, noteId: ownNoteId };
  }

  /** Write the decision on the capture over the version read. False when another delivery decided first. */
  async function recordDecision(doc, decision, { at, history }) {
    const status = OUTCOME_STATUS[decision.outcome];
    const reason = DECISION_REASONS.includes(decision.reason) ? decision.reason : null;
    const next = {
      ...doc,
      status,
      decision: {
        outcome: status,
        reason,
        tags: decision.tags || [],
        proposedTerms: decision.proposedTerms || [],
        why: decision.why || {},
        version: decision.version || null,
        noteId: decision.noteId || null,
        recurrenceOf: decision.recurrenceOf || null,
        relatedNoteId: decision.relatedNoteId || null,
        decidedAt: at,
      },
      history: [...(Array.isArray(doc.history) ? doc.history : []), { at, status, reason, by: history }].slice(-MAX_HISTORY),
    };
    try {
      await store.replaceDocIfMatch(RECORDS, next, { partitionKey: ownerId });
      return true;
    } catch (error) {
      if (isPreconditionFailed(error)) return false;
      throw error;
    }
  }

  return Object.freeze({
    /** True when the owner has paused the router (the kill switch). */
    async isPaused() {
      const settings = await read(ROUTER_SETTINGS_ID);
      return settings?.paused === true;
    },

    /**
     * Route one capture. Answers what happened, in words from a fixed list:
     * `paused`, `missing`, `already-decided`, or the outcome written.
     */
    async route(candidateId) {
      if (await this.isPaused()) return { outcome: 'paused' };
      const doc = await readCandidate(candidateId);
      if (!doc) return { outcome: 'missing' };
      if (doc.status !== 'received') return { outcome: 'already-decided' };
      const decision = await decide(doc);
      const written = await recordDecision(doc, decision, { at: now().toISOString(), history: 'router' });
      return { outcome: written ? OUTCOME_STATUS[decision.outcome] : 'already-decided' };
    },

    /**
     * The rescue path: a dropped capture is held as proposed, for the owner
     * to look at. It is never admitted from here. Answers false when the
     * capture is not dropped (or another write got there first).
     */
    async rescue(candidateId) {
      const doc = await readCandidate(candidateId);
      if (!doc || doc.status !== 'dropped') return false;
      return recordDecision(
        doc,
        { outcome: 'propose', reason: 'rescued', tags: doc.decision?.tags || [], why: doc.decision?.why || {}, version: doc.decision?.version },
        { at: now().toISOString(), history: 'owner' },
      );
    },
  });
}
