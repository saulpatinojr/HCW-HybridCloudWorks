/**
 * brain-capture/make-note.js — the owner makes a held capture a note
 * (#2476, Part A). It is the one way a held or rescued capture leaves
 * "Proposed areas", and only the owner's captures window calls it (window.js).
 *
 * The rules never read the text again here and no model is called: the owner
 * has decided. The owner also picks the tags, from the vault's own topic tags
 * and no others, so this never makes a new tag.
 *
 * Which note it becomes:
 *
 *   - its own, at an id worked out from the capture, so a second press finds
 *     the first press's note. That is the id the router would have used, or,
 *     when another capture of the same source has that note already, an id
 *     made from this capture's receipt;
 *   - unless the same words (and the same link, if it has one) are on a note
 *     already. Then it joins that note, as the router does, so there is never a
 *     second note of the same thing. The note keeps the tags it has. An archived
 *     or full note takes nothing, so the capture gets its own.
 *
 * The note is saved first and the decision second. A press that stopped
 * between the two is finished by the next one: the note carries the capture's
 * receipt, so nothing is added to it twice.
 */
import { digest, fail } from '../brain/model.js';
import { MAX_NOTE_TAGS } from './classify.js';
import { sourceNoteId } from './decide.js';
import { NoteBusyError, NoteClosedError, appendCapture, createCaptureNote, hasReceipt } from './note-writer.js';
import { recordDecision } from './router.js';
import { RouteLaterError, claimWords, noteWithTheseWords, readCandidate, readNote, takeWords } from './same-words.js';
import { isTopicTag } from './tag-registry.js';

/** Why the capture is a note: the owner pressed the button. */
export const MADE_BY_OWNER = 'made-by-owner';

/** The id of a capture's own note when its source has a note already. */
export const receiptNoteId = (receiptId) => `capture-${digest(`receipt\n${receiptId}`).slice(0, 40)}`;

/** The tags the owner picked: topic tags the vault has, a few at most, or none. */
export function pickedTags(tags) {
  if (!Array.isArray(tags) || !tags.every(isTopicTag)) fail(400, 'INVALID', 'Pick tags from the list of topic tags only.');
  const picked = [...new Set(tags)];
  if (picked.length > MAX_NOTE_TAGS) fail(400, 'INVALID', `Pick at most ${MAX_NOTE_TAGS} tags.`);
  return picked;
}

async function ownNoteId(deps, doc) {
  const [bySource, byReceipt] = [sourceNoteId(doc.agent, doc.sourceId), receiptNoteId(doc.receiptId)];
  // An earlier press may have made it there, and the source's note may be gone since.
  if (await readNote(deps, byReceipt)) return byReceipt;
  const note = await readNote(deps, bySource);
  return !note || hasReceipt(note, doc) ? bySource : byReceipt;
}

/** "Saved for later" with two different links is two things, so a link joins only a note that has it. */
const sameLink = ({ urls = [] }, { url }) => !url || urls.includes(url);

/** Add the capture to the note that has the same words; null when that note is archived or full. */
async function joined({ notes, now }, note, doc) {
  try {
    return await appendCapture(notes, note, doc, { sameText: true, now });
  } catch (error) {
    if (error instanceof NoteClosedError) return null;
    throw error;
  }
}

/**
 * Claim the words for this capture's own note, then write it. The claim is made
 * again on every press, so another capture with the same words waits for this
 * note. Null when another capture of the same source took the id meanwhile:
 * this one is not added to that note, because its words or link may differ.
 */
async function createOwn(deps, record, doc, reading, noteId) {
  // A record just written here has no version yet, and says all of this already.
  if (record._etag) await takeWords(deps, record, doc, noteId);
  return createCaptureNote(deps.notes, noteId, doc, reading, { now: deps.now });
}

/** Save the capture on its own note, or on the one that has its words; answers that note. */
async function saveNote(deps, doc, reading) {
  const noteId = await ownNoteId(deps, doc);
  const record = await claimWords(deps, doc, noteId);
  if (record.candidateId !== doc.id) {
    const same = await noteWithTheseWords(deps, record);
    const joins = same && (hasReceipt(same, doc) || sameLink(same, doc));
    const note = joins && (await joined(deps, same, doc));
    if (note) return note;
  }
  const own = await createOwn(deps, record, doc, reading, noteId);
  if (own) return own;
  const again = await claimWords(deps, doc, null);
  return (await createOwn(deps, again, doc, reading, receiptNoteId(doc.receiptId))) || fail(409, 'BUSY', 'The note could not be saved just now. Try again.');
}

/** What is kept on the capture: the note, the tags that note has, and what the router had read. */
function decisionFor(note, { version = null, why = {}, proposedTerms = [] }) {
  const tags = (note.tags || []).filter(isTopicTag);
  return {
    outcome: 'admit',
    reason: MADE_BY_OWNER,
    version,
    why,
    tags,
    // Still a sign of a new area when no tag was picked for it (signals-read.js counts these).
    proposedTerms: tags.length ? [] : proposedTerms,
    noteId: note.id,
  };
}

/** The refusals in words for the page; anything else is passed on as it is. */
function explained(error) {
  if (error instanceof RouteLaterError)
    fail(409, 'BUSY', 'These words are being made a note already. Refresh the list in a minute. If this one is still held after half an hour, press again.');
  if (error instanceof NoteBusyError)
    fail(409, 'BUSY', 'The note with these words was being changed at the same time, so nothing was added. Try again.');
  if (error instanceof NoteClosedError) fail(409, 'NOTE_CLOSED', 'Its note is archived or full, so nothing was added.');
  throw error;
}

const isNoteNow = (doc) => doc?.status === 'admitted' && Boolean(doc.decision?.noteId);

/**
 * Make one held capture a note.
 *
 * @param {{ store: object, ownerId: string, notes: { repo: object, sources: object }, now: () => Date }} deps
 * @param {string} candidateId
 * @param {string[]} tags from `pickedTags`
 * @returns {Promise<{ doc: object, made: boolean, joined: boolean }>} the capture as it stands; `made` is false when it was a note already, `joined` is true when it went on a note that was there
 */
export async function makeNote(deps, candidateId, tags) {
  const doc = await readCandidate(deps, candidateId);
  if (isNoteNow(doc)) return { doc, made: false, joined: false };
  if (doc?.status !== 'proposed')
    fail(409, 'NOT_HELD', 'Only a held capture can be made a note. Refresh the list to see where this one stands.');
  const held = doc.decision || {};
  const why = Object.fromEntries(Object.entries(held.why || {}).filter(([tag]) => tags.includes(tag)));
  const note = await saveNote(deps, doc, { reason: MADE_BY_OWNER, version: held.version ?? null, tags, why }).catch(explained);
  const made = await recordDecision(deps, doc, decisionFor(note, held), 'owner');
  const after = await readCandidate(deps, candidateId);
  if (!isNoteNow(after)) fail(409, 'BUSY', 'This capture was being changed at the same time. Refresh the list and try again.');
  return { doc: after, made, joined: note.properties?.capture?.receipts?.[0] !== doc.receiptId };
}
