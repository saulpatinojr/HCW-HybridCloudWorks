/**
 * brain-capture/router.js — what happens to a capture after an agent key
 * sends it (#2476, Part A, slice one, step 2).
 *
 * The router runs as a platform job (route-job.js), never in the agent's
 * request. For one capture still `received` it:
 *
 *   1. **Stops if the owner paused it.** The kill switch is one record in
 *      the brain's own store (`capture-router`, `paused: true`). A paused
 *      router leaves every capture `received`, stored and not routed, until
 *      its key sends it again or the owner routes it again (route-job.js). The
 *      owner's captures window sets the record (router-switch.js).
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
 *      to; the capture is held for the owner instead. (decide.js; what
 *      remembers the words is same-words.js.)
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
 * straight away. Only the owner makes a held capture a note (make-note.js). How long a dropped capture is kept is still the owner's
 * decision (#2476); nothing deletes one yet.
 */
import { RECORDS } from '../brain/model.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { DECISION_REASONS } from './candidate.js';
import { decideCapture } from './decide.js';
import { readCandidate } from './same-words.js';

/** The kill switch's record, in the owner's partition of the brain's store. */
export const ROUTER_SETTINGS_ID = 'capture-router';

/** The most history lines kept on one capture. */
export const MAX_HISTORY = 20;

const OUTCOME_STATUS = Object.freeze({ admit: 'admitted', propose: 'proposed', drop: 'dropped' });

/** What a decision leaves out reads as nothing decided, never as undefined. */
const NOTHING_MORE = Object.freeze({
  tags: [],
  proposedTerms: [],
  why: {},
  version: null,
  noteId: null,
  recurrenceOf: null,
  relatedNoteId: null,
});

/** The capture as it is stored once decided: its status, the decision and one more history line. */
function decidedDocument(doc, { outcome, reason: given, ...details }, { at, by }) {
  const status = OUTCOME_STATUS[outcome];
  const reason = DECISION_REASONS.includes(given) ? given : null;
  const history = Array.isArray(doc.history) ? doc.history : [];
  return {
    ...doc,
    status,
    decision: { ...NOTHING_MORE, ...details, outcome: status, reason, decidedAt: at },
    history: [...history, { at, status, reason, by }].slice(-MAX_HISTORY),
  };
}

/** Write the decision over the version read. False when another delivery decided first. */
export async function recordDecision({ store, ownerId, now }, doc, decision, by) {
  try {
    await store.replaceDocIfMatch(RECORDS, decidedDocument(doc, decision, { at: now().toISOString(), by }), {
      partitionKey: ownerId,
    });
    return true;
  } catch (error) {
    if (isPreconditionFailed(error)) return false;
    throw error;
  }
}

async function isPaused({ store, ownerId }) {
  const settings = await store.readDoc(RECORDS, ROUTER_SETTINGS_ID, ownerId);
  return settings?.paused === true;
}

async function routeOne(deps, candidateId) {
  if (await isPaused(deps)) return { outcome: 'paused' };
  const doc = await readCandidate(deps, candidateId);
  if (!doc) return { outcome: 'missing' };
  if (doc.status !== 'received') return { outcome: 'already-decided' };
  const decision = await decideCapture(deps, doc);
  const written = await recordDecision(deps, doc, decision, 'router');
  return { outcome: written ? OUTCOME_STATUS[decision.outcome] : 'already-decided' };
}

async function rescueOne(deps, candidateId) {
  const doc = await readCandidate(deps, candidateId);
  if (doc?.status !== 'dropped') return false;
  const { tags = [], why = {}, version = null } = doc.decision || {};
  return recordDecision(deps, doc, { outcome: 'propose', reason: 'rescued', tags, why, version }, 'owner');
}

/**
 * @param {object} options
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }} options.store
 * @param {object} options.repo the Second Brain repository (brain/repository.js), for notes
 * @param {{ indexItem: Function }} options.sources the brain's search index (brain/sources.js)
 * @param {string} options.ownerId the brain's owner partition
 * @param {() => Date} [options.now]
 */
export function createCaptureRouter({ store, repo, sources, ownerId, now = () => new Date() }) {
  if (!ownerId) throw new Error('createCaptureRouter: the brain owner is not configured');
  const deps = { store, ownerId, notes: { repo, sources }, now };
  return Object.freeze({
    /** True when the owner has paused the router (the kill switch). */
    isPaused: () => isPaused(deps),

    /**
     * Route one capture. Answers what happened, in words from a fixed list:
     * `paused`, `missing`, `already-decided`, or the outcome written.
     */
    route: (candidateId) => routeOne(deps, candidateId),

    /**
     * The rescue path: a dropped capture is held as proposed, for the owner
     * to look at. It is never admitted from here. Answers false when the
     * capture is not dropped (or another write got there first).
     */
    rescue: (candidateId) => rescueOne(deps, candidateId),
  });
}
