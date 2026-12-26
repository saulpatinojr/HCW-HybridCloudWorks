/**
 * episode-write.js — the one way a run writes a Listen & Learn chapter.
 *
 * A run takes minutes, and the owner may approve, edit or delete the chapter
 * meanwhile. So the chapter is read again just before the write, the change
 * is worked out from what is there now, and the write goes through only if
 * nobody wrote in between; when somebody did, it is read and worked out again.
 *
 * A chapter marked deleted is not a chapter to add to: what is written over
 * it starts from nothing, so it does not get the old one's approval back.
 * One deleted while the run was making it is not written at all: the owner
 * said no to it after asking for it.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';

export const EPISODE_CONTAINER = 'listen_and_learn_episodes';

const MAX_WRITE_TRIES = 5;

/** Marked deleted, and kept only until the clean-up. */
export const isSoftDeleted = (doc) => Boolean(doc?.softDeletedAt || doc?.softDeleteExpiresAt);

/** The stored document, or null when there is none or it is marked deleted. */
export const liveDoc = (doc) => (doc && !isSoftDeleted(doc) ? doc : null);

/** The episode, or its whole book, was deleted after the run that makes it began. */
export class DeletedDuringRunError extends AuthoredError {
  constructor(what) {
    super(`The ${what} was deleted while it was being made, so nothing was saved.`, { code: 'deleted_during_run' });
    this.bookDeleted = what === 'book';
  }
}

/** Refuse to write over a document deleted at or after `startedAt`; one deleted before counts as absent. */
export function assertNotDeletedSince(doc, startedAt, what) {
  if (Date.parse(doc?.softDeletedAt) >= Date.parse(startedAt)) throw new DeletedDuringRunError(what);
}

/** Another write got there first, or the clean-up removed the row since it was read. */
const readAgain = (error) => isLostWriteRace(error) || error?.code === 404;

/**
 * Write one document from what is stored now.
 *
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }} store
 * @param {{ container: string, id: string, partitionKey: string }} key
 * @param {(stored: object|null) => object|null} change the whole document to
 *   write, from the stored one as it is now (deleted ones included, so the
 *   caller decides); null writes nothing, and a throw stops the write
 * @returns {Promise<object|null>} what was written, or null
 */
export async function writeFromStored(store, { container, id, partitionKey }, change) {
  for (let attempt = 1; ; attempt += 1) {
    const stored = (await store.readDoc(container, id, partitionKey)) || null;
    const next = change(stored);
    if (!next) return null;
    try {
      if (stored) await store.replaceDocIfMatch(container, { ...next, _etag: stored._etag }, { partitionKey });
      else await store.createDoc(container, next);
      return next;
    } catch (error) {
      if (!readAgain(error) || attempt >= MAX_WRITE_TRIES) throw error;
    }
  }
}

/** Write one chapter; see writeFromStored for `change` and the answer. */
export const writeEpisode = (store, { id, setId }, change) =>
  writeFromStored(store, { container: EPISODE_CONTAINER, id, partitionKey: setId }, change);
