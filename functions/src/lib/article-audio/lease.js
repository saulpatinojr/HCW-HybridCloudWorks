/**
 * lease.js — one article is read aloud at a time (ADR 0056). The monthly limit
 * and the plan's credits are both checked before a reading and spent during
 * it, so two readings at once could each pass a check that only one of them
 * fits. One small record, `admin_config/article_audio_lease`, says who is
 * reading; it is taken and given back under its version, and one whose job
 * died is taken over after 20 minutes.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isMaking } from './model.js';

export const LEASE_ID = 'article_audio_lease';

const read = (store) => store.readDoc('admin_config', LEASE_ID, ADMIN_CONFIG_PARTITION);
const write = (store, doc, run) => {
  const next = { id: LEASE_ID, configScope: ADMIN_CONFIG_PARTITION, run };
  return doc
    ? store.replaceDocIfMatch('admin_config', { ...next, _etag: doc._etag }, { partitionKey: ADMIN_CONFIG_PARTITION })
    : store.createDoc('admin_config', next);
};

/** Take it for `run` (`{ status: 'making', token, startedAt }`); false when another reading holds it. */
export async function takeLease(store, run, nowMs) {
  const doc = await read(store);
  if (isMaking(doc?.run, nowMs)) return false;
  try {
    await write(store, doc, run);
    return true;
  } catch (error) {
    if (isLostWriteRace(error)) return false;
    throw error;
  }
}

/** Give it back, if it is still this run's. A failure is left to the 20 minutes. */
export async function giveLeaseBack(store, run) {
  try {
    const doc = await read(store);
    if (doc?.run?.token === run.token) await write(store, doc, null);
  } catch {
    // Refused once the job's time is up, or taken over: either way it is not ours to write.
  }
}
