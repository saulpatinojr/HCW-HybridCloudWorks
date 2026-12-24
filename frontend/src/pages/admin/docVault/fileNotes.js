/**
 * "Write notes with AI" on a stored file (2026-12-24): the server reads the
 * file kept with a document and answers short notes about it (what it is,
 * who issued it, dates, numbers, anything that expires). Nothing is saved by
 * the request; the notes go into the form's Notes box and the owner saves
 * them, or not.
 *
 *   POST cms/doc-vault/{documentId}/notes   {}
 *     answers { ok, notes, source, truncated }
 *
 * The file is read by the Claude API first and by Microsoft Foundry when the
 * Claude API cannot serve (owner decision 2026-12-24); which one is the
 * server's business and this file never names a model.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before this route answers 404 or 405 with no
 * code of its own; `notesRouteMissing` is that, and the form then says the
 * button arrives with the next deploy and stays usable by hand.
 */
import { postJSON } from '@/lib/api';
import { isOwnText } from '@/lib/pickedText';
import { notesRoute } from './docVaultModel';

/** Did a server with no notes route answer? Its 404 or 405 carries no code; the route's own always do. */
export const notesRouteMissing = (error) =>
  (error?.status === 404 || error?.status === 405) && !error?.code;

const BY_HAND = 'Type the notes by hand for now.';

/** One plain sentence for each way the request can fail, by the server's code. */
const FAILURES = {
  UNREADABLE: `This file could not be read: it may be a scan with no text in it, or a kind of file that holds no text. ${BY_HAND}`,
  NO_FILE: `This document holds no stored file to read. ${BY_HAND}`,
  NOTES_SWITCHED_OFF: `Document notes are switched off. Turn "Document notes" on under AI Engine, then try again. ${BY_HAND}`,
  AI_NOT_CONFIGURED: `No AI service is set up for document notes: it uses the Claude API first and Microsoft Foundry second, and neither is ready. ${BY_HAND}`,
  DAILY_CAP: `Today's limit for AI notes has been reached. It starts again tomorrow. ${BY_HAND}`,
  TIMEOUT: `Reading the file took too long. Try again, or type the notes by hand.`,
  AI_FAILED: `The AI service did not answer. Try again, or type the notes by hand.`,
  INVALID_ANSWER: `The AI service gave no notes that could be used. Try again, or type the notes by hand.`,
  IN_TRASH: 'This document is in Trash. Put it back first.',
  NOT_FOUND: 'This document, or its file, is no longer in the vault.',
};
export const NOTES_NOT_AVAILABLE_YET = `Writing notes with AI arrives with the next server deploy. ${BY_HAND}`;
const NEEDS_PUBLISHER = 'Writing notes with AI needs the publisher role.';
const FAILED = 'The notes could not be written this time. Try again, or type the notes by hand.';
/** The browser stopped waiting: lib/api.js words it "timed out after N s". */
const browserGaveUp = (error) => !error?.status && /timed out/i.test(error?.message ?? '');

/** The sentence the form shows when the request did not answer with notes. */
export function notesFailure(error) {
  if (notesRouteMissing(error)) return NOTES_NOT_AVAILABLE_YET;
  if (error?.status === 403 && !error?.code) return NEEDS_PUBLISHER;
  if (browserGaveUp(error)) return FAILURES.TIMEOUT;
  return FAILURES[error?.code] || FAILED;
}

/**
 * Ask for notes about a document's stored file (the first one, when it has
 * several). Resolves to the notes as text; throws the API's error.
 */
export async function requestFileNotes(documentId) {
  const answer = await postJSON(notesRoute(documentId), {});
  const notes = typeof answer?.notes === 'string' ? answer.notes.trim() : '';
  if (!notes) throw Object.assign(new Error('no notes'), { code: 'INVALID_ANSWER' });
  return notes;
}

/**
 * Where notes that just arrived go. The Notes box is filled only when it is
 * empty or still holds exactly what an earlier press wrote; text the owner
 * typed is never replaced without being asked (the rule of lib/pickedText.js).
 * @param {string} held  What the box holds now.
 * @param {string} wrote What an earlier press put there, or ''.
 * @returns {'fill'|'offer'}
 */
export const notesPlacement = (held, wrote) => (isOwnText(held, wrote) ? 'offer' : 'fill');

/** The box after "Add below": what was typed, a blank line, then the notes. */
export const notesAddedBelow = (held, notes) => `${String(held ?? '').trimEnd()}\n\n${notes}`;

export const NOTES_FILLED =
  'Notes written from the file. Read them over, then press Save changes to keep them.';
export const NOTES_OFFERED =
  'The box already holds your own text, so nothing was changed. The notes are below.';
