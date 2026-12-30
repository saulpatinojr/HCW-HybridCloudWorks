/**
 * library.js — reads and writes the owner's writing guidelines, and the short
 * cache the AI router reads them through.
 *
 * One read door for every writer: what the owner saved is what the next piece
 * is written with, within CACHE_TTL_MS, in every warm worker. A read that
 * fails keeps the last text that was read, because writing a piece in no voice
 * at all is worse than writing it with a text one minute old.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { errorFacts } from '../http/error-response.js';
import { CHANGES, GUIDELINE_FILES, GUIDELINE_IDS, GUIDELINE_PARTITION, GuidelineRefused, activeVersion, asRecord } from './files.js';

export const CACHE_TTL_MS = 60_000;

const read = (store, id) => store.readDoc('admin_config', GUIDELINE_FILES[id].docId, GUIDELINE_PARTITION);

/** One file's record and the etag it was read with (null when it is not stored yet). */
export async function readRecord(store, id) {
  const stored = await read(store, id);
  return { record: asRecord(id, stored), etag: stored?._etag ?? null };
}

/**
 * Read, change, write. Refused when the file changed since the page read it
 * (`basedOn`), or while this ran, so nobody's edit is lost without a word.
 *
 * @param {{ store: object, now: () => Date }} deps
 * @param {{ id: string, action: keyof typeof CHANGES, basedOn?: string|null, input: object }} change
 * @returns {Promise<object>} the record that was written
 */
export async function changeRecord({ store, now }, { id, action, basedOn, input }) {
  const conflict = () =>
    new GuidelineRefused(`${GUIDELINE_FILES[id].name} changed after you opened it, so yours was not saved. Copy your text, reload the page and try again.`, { status: 409, code: 'GUIDELINE_CONFLICT' });
  const { record, etag } = await readRecord(store, id);
  if (basedOn !== undefined && basedOn !== etag) throw conflict();
  const savedAt = now().toISOString();
  const doc = { ...CHANGES[action](record, { ...input, id, savedAt }), updatedAt: savedAt };
  try {
    if (etag) await store.replaceDocIfMatch('admin_config', { ...doc, _etag: etag }, { partitionKey: GUIDELINE_PARTITION });
    else await store.createDoc('admin_config', doc);
    return doc;
  } catch (error) {
    if (isLostWriteRace(error)) throw conflict();
    throw error;
  }
}

/**
 * The texts in use, `{ voice, tone, content }`, each `{ name, version, text }`
 * or null. With no store (unit tests) every one is null.
 *
 * @param {{ store?: { readDoc?: Function }|null, now?: () => number, log?: { warn?: Function } }} deps
 * @returns {(log?: { warn?: Function }) => Promise<Record<string, { name: string, version: number, text: string }|null>>}
 */
export function createGuidelinesLoader({ store = null, now = Date.now, log = {} } = {}) {
  let cache = { value: Object.fromEntries(GUIDELINE_IDS.map((id) => [id, null])), readAt: null };

  async function inUse(id, say) {
    try {
      const found = activeVersion(asRecord(id, await read(store, id)));
      return { text: found && { name: GUIDELINE_FILES[id].name, version: found.version, text: found.text }, read: true };
    } catch (error) {
      say.warn?.(`writing-guidelines: ${GUIDELINE_FILES[id].name} could not be read, using the last text read: ${errorFacts(error)}`);
      return { text: cache.value[id], read: false };
    }
  }

  return async function load(say = log) {
    if (typeof store?.readDoc !== 'function') return cache.value;
    const at = now();
    if (cache.readAt !== null && at - cache.readAt < CACHE_TTL_MS) return cache.value;
    const found = await Promise.all(GUIDELINE_IDS.map((id) => inUse(id, say)));
    // A read that failed is tried again on the next call, not in a minute.
    const readAt = found.every(({ read: ok }) => ok) ? at : null;
    cache = { value: Object.fromEntries(GUIDELINE_IDS.map((id, index) => [id, found[index].text])), readAt };
    return cache.value;
  };
}
