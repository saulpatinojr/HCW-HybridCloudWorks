/**
 * former-addresses-save.js: a save that moves a live piece keeps its former
 * address (former-addresses.js, ADR 0063). A save cannot touch the slug, but
 * it can change the provider or the publish target, and the page is built
 * under those.
 */
import { CHANGED_SINCE_READ } from './content-status-transition.js';
import { formerAddressUpdate } from './former-addresses.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';

/** Thrown when the piece changed between the read and a write that moves it; nothing was written. */
export class PieceChangedError extends Error {}

/**
 * The save's write. One that does not move the piece is written exactly as
 * before. One that does carries the former address and the version that was
 * read, because the list was worked out from that version.
 *
 * @param {{ store: { patchDoc: Function }, write: Function }} deps `write` is the save's own write
 * @param {string} contentId
 * @param {object} patch the fields to write, with `updatedAt`
 * @param {{ currentData: object, writeArgs: Array<{ ifMatch: string }> }} target
 */
export async function writeMovedPiece({ store, write }, contentId, patch, { currentData, writeArgs }) {
  const former = formerAddressUpdate(currentData, patch, patch.updatedAt);
  const full = { ...patch, ...former };
  if (!former.formerAddresses || writeArgs.length > 0) return write(store, contentId, full, writeArgs);
  try {
    return await store.patchDoc('content', contentId, full, { ifMatch: currentData._etag });
  } catch (error) {
    if (isPreconditionFailed(error)) throw new PieceChangedError();
    throw error;
  }
}

/** The answer to a save that failed: the 409 when a move lost its race, otherwise whatever `otherwise()` answers. */
export const failedMoveAnswer = (error, refuse, otherwise) =>
  error instanceof PieceChangedError ? refuse(409, CHANGED_SINCE_READ) : otherwise();
