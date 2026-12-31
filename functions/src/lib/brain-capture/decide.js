/**
 * brain-capture/decide.js — the router's decision for one capture (#2476,
 * Part A, slice one, step 2): which of the owner's three outcomes it gets,
 * and which note it goes to. router.js calls it and records the answer;
 * router.js's header has the rules in order.
 *
 * A capture is read by the rules first (classify.js). Only one strong enough
 * to be admitted by itself is ever added to a note, so a repeat cannot carry
 * weak or useless text into the brain.
 */
import { BrainError, digest } from '../brain/model.js';
import { classifyCandidate } from './classify.js';
import { NoteClosedError, admitCapture, appendCapture, hasReceipt } from './note-writer.js';
import { claimWords, noteWithTheseWords, readNote, rememberWords, takeWords } from './same-words.js';

/** The note a key's source id goes to: the same source always lands on the same note, so a race cannot make twins. */
export const sourceNoteId = (agentId, sourceId) => `capture-${digest(`${agentId}\n${sourceId}`).slice(0, 40)}`;

/** A note save that will never succeed as it is (archived, full, or a field the note rules refuse): hold the capture, do not retry. */
const isPermanentNoteRefusal = (error) =>
  error instanceof NoteClosedError || (error instanceof BrainError && [400, 413].includes(Number(error.status)));

/** Held for the owner beside a note it might belong to; never admitted. */
const hold = (reading, relatedNoteId) => ({
  ...reading,
  outcome: 'propose',
  reason: reading.outcome === 'admit' ? 'held-for-owner' : reading.reason,
  noteId: null,
  relatedNoteId,
});

/** A capture already on its note (a job that stopped after the save and before the decision): record what that save was. */
function replayed(note, doc, reading) {
  const { receipts = [], tags, why, rules } = note.properties?.capture || {};
  const first = receipts[0] === doc.receiptId;
  return {
    ...reading,
    // This reading may differ from the saved one: a page read then may not answer now.
    ...(first && { why: why || reading.why, version: rules || reading.version }),
    outcome: 'admit',
    reason: first ? 'fits-existing-tag' : 'duplicate-appended',
    tags: first && Array.isArray(tags) ? tags : reading.tags,
    noteId: note.id,
  };
}

/** Run one note save; a note that cannot take the capture holds it for the owner instead. */
async function admitted(save, decision, relatedNoteId) {
  try {
    await save();
    return decision;
  } catch (error) {
    if (!isPermanentNoteRefusal(error)) throw error;
    return hold(decision, relatedNoteId);
  }
}

/** Add a strong capture to a note, unless it is there already. */
function addTo({ notes, now }, note, doc, reading, { sameText, reason }) {
  if (hasReceipt(note, doc)) return replayed(note, doc, reading);
  return admitted(() => appendCapture(notes, note, doc, { sameText, now }), { ...reading, reason, noteId: note.id }, note.id);
}

/** The source has a note already: a strong capture joins it, a weak one is held beside it. */
async function decideBesideSource(deps, doc, reading, note) {
  if (hasReceipt(note, doc)) {
    await rememberWords(deps, doc, note.id);
    return replayed(note, doc, reading);
  }
  if (reading.outcome === 'drop') return reading;
  if (reading.outcome === 'propose') return hold(reading, note.id);
  const decision = await addTo(deps, note, doc, reading, { sameText: false, reason: 'duplicate-appended' });
  // Remembered once they are on the note, so the same words from elsewhere join it too.
  if (decision.outcome === 'admit') await rememberWords(deps, doc, note.id);
  return decision;
}

/** Held with no note: points at the first capture with the same words, when there is one. */
async function decideHeld(deps, doc, reading) {
  const record = await claimWords(deps, doc, null);
  // A first run that read the page may have put this capture on a note already.
  const note = record.noteId ? await readNote(deps, record.noteId) : null;
  if (note && hasReceipt(note, doc)) return replayed(note, doc, reading);
  return record.candidateId === doc.id ? reading : { ...reading, recurrenceOf: record.candidateId };
}

/**
 * Strong enough to admit: joins the note that has the same words, or gets
 * its own. The key is answered as for any admit, so it is not told that
 * another key sent these words. One case does show: when the note with the
 * same words is archived or full, the receipt says `held-for-owner`.
 */
async function decideStrong(deps, doc, reading, ownNoteId) {
  const record = await claimWords(deps, doc, ownNoteId);
  if (record.candidateId !== doc.id) {
    const note = await noteWithTheseWords(deps, record);
    if (note) return addTo(deps, note, doc, reading, { sameText: true, reason: 'fits-existing-tag' });
    await takeWords(deps, record, doc, ownNoteId);
  }
  const { notes, now } = deps;
  return admitted(() => admitCapture(notes, ownNoteId, doc, reading, { now }), { ...reading, noteId: ownNoteId }, null);
}

/**
 * The decision for one capture, writing a note when it is admitted.
 * `pageWords` are the words of a saved link's page, when it was read. They are
 * only searched for tags; the note holds the capture's own text.
 */
export async function decideCapture(deps, doc, pageWords = '') {
  const reading = classifyCandidate({ ...doc, pageWords });
  const ownNoteId = sourceNoteId(doc.agent, doc.sourceId);
  const sourceNote = await readNote(deps, ownNoteId);
  if (sourceNote) return decideBesideSource(deps, doc, reading, sourceNote);
  if (reading.outcome === 'drop') return reading;
  return reading.outcome === 'propose' ? decideHeld(deps, doc, reading) : decideStrong(deps, doc, reading, ownNoteId);
}
