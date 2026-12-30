/**
 * worker.js — put activated keys into THIS worker, and keep the others in step.
 *
 * A worker (one running copy of the server) gets its keys once, when it
 * starts. An activation changes them in the worker that answered the request;
 * every other worker learns of it here, from the record in the database, at
 * most once every `SYNC_EVERY_MS`, while it is answering something.
 *
 * Nothing here can break a request: `syncSoon` does not wait and does not
 * throw, and a key that cannot be read is left as it was and tried again.
 */
import { SECRET_CATALOG, findBySecretName } from '../secret-catalog.js';
import { isCurrentActivation, readState } from '../secret-state.js';
import { errorCode } from '../http/error-response.js';
import { NOT_ACTIVATABLE, readActivationSwitch } from './store.js';

export const SYNC_EVERY_MS = 45_000;

/**
 * How long an accepted key is still handed to workers. Azure re-reads every
 * Key Vault reference within 24 hours, so a worker started later already has
 * it. A held previous key has no such limit: the newest version is the
 * refused one, and stays so until another is saved.
 */
export const ACTIVE_PIN_MS = 25 * 60 * 60 * 1000;

/** The version workers should run for one record, or null for "what the platform gave". */
export function pinnedVersion(record, nowMs) {
  if (!isCurrentActivation(record)) return null;
  const { result, version, at } = record.activation;
  if (typeof version !== 'string' || !version) return null;
  if (result === 'rejected') return version;
  if (result !== 'active') return null;
  return nowMs - Date.parse(at ?? '') < ACTIVE_PIN_MS ? version : null;
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 * @param {Record<string, string|undefined>} deps.env the worker's own environment
 * @param {{ read: Function }} deps.reader
 * @param {() => number} [deps.nowMs]
 */
export function createWorkerKeys({ store, env, reader, nowMs = Date.now }) {
  /** secret name → { version } this worker was given by an activation. */
  const applied = new Map();
  let running = null;
  let lastAt = Number.NEGATIVE_INFINITY;

  const apply = (name, value, version) => {
    env[findBySecretName(name).setting] = value;
    applied.set(name, { version });
  };

  async function syncOnce(log) {
    if (!(await readActivationSwitch(store)).enabled) return;
    const records = await readState(store);
    for (const { secret } of SECRET_CATALOG) {
      const version = NOT_ACTIVATABLE[secret] ? null : pinnedVersion(records[secret], nowMs());
      if (!version || applied.get(secret)?.version === version) continue;
      try {
        const { value } = await reader.read(secret, version);
        if (value) apply(secret, value, version);
      } catch (error) {
        log?.warn?.(`[secret-activation] one key could not be read (${errorCode(error)})`);
      }
    }
  }

  /** Bring this worker up to date now. Callers that need the answer await it; it can throw. */
  function sync(log = null) {
    running ??= syncOnce(log).finally(() => {
      running = null;
      lastAt = nowMs();
    });
    return running;
  }

  return {
    applied,
    apply,
    sync,
    /** The per-invocation nudge: at most one read per SYNC_EVERY_MS, never awaited, never throws. */
    syncSoon(log = null) {
      if (running || nowMs() - lastAt < SYNC_EVERY_MS) return;
      sync(log).catch((error) => log?.warn?.(`[secret-activation] sync failed (${errorCode(error)})`));
    },
  };
}
