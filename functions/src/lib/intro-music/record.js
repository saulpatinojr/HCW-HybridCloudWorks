/**
 * record.js — every write to the intro music record, made under the version
 * it was read at (`ifMatch`) and tried again when someone else wrote first, so
 * the job and the page cannot undo each other.
 */
import { randomBytes } from 'node:crypto';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { errorCode } from '../http/error-response.js';
import { INTRO_MUSIC_CONFIG_ID, INTRO_MUSIC_CONTAINER, introRecord, readIntroDoc, trackFile } from './model.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

const MAX_ATTEMPTS = 4;

export const newTrackId = (now) =>
  `${now.toISOString().replace(/\D/g, '').slice(0, 14)}${randomBytes(3).toString('hex')}`;

/**
 * @param {{ readDoc: Function, createDoc: Function, replaceDocIfMatch: Function }} store
 * @param {(record: object) => object} change may throw to refuse; is called again after a lost race
 * @returns {Promise<{ before: object, after: object }>}
 */
export async function changeIntro(store, change) {
  for (let attempt = 1; ; attempt += 1) {
    const doc = await readIntroDoc(store);
    const before = introRecord(doc);
    const after = change(before);
    const next = { ...after, id: INTRO_MUSIC_CONFIG_ID, configScope: ADMIN_CONFIG_PARTITION };
    try {
      if (doc) await store.replaceDocIfMatch('admin_config', { ...next, _etag: doc._etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
      else await store.createDoc('admin_config', next);
      return { before, after };
    } catch (error) {
      if (!isLostWriteRace(error) || attempt === MAX_ATTEMPTS) throw error;
    }
  }
}

/** Delete the files the record no longer names. Best effort: they have no address. */
export async function removeUnusedTracks({ storage, log }, before, after) {
  const kept = new Set([after.draft?.id, after.saved?.id]);
  const gone = new Set([before.draft?.id, before.saved?.id].filter((id) => id && !kept.has(id)));
  for (const id of gone) {
    try {
      await storage.deleteBlob(INTRO_MUSIC_CONTAINER, trackFile(id));
    } catch (error) {
      log?.warn?.(`intro-music: an old file was not deleted (${errorCode(error)})`);
    }
  }
}

/**
 * Remove music that was stored but is not on the record: nothing would ever
 * name it. The record is read first, because a write whose answer was lost may
 * still have landed.
 */
export async function discardUnkept({ store, storage }, { id }) {
  const { draft, saved } = introRecord(await readIntroDoc(store).catch(() => ({ draft: { id } })));
  if (draft?.id === id || saved?.id === id) return;
  await storage.deleteBlob(INTRO_MUSIC_CONTAINER, trackFile(id)).catch(() => {});
}
