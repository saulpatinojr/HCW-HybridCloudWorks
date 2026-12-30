/**
 * worker.js — put activated keys into THIS worker, and keep the others in step.
 *
 * A worker (one running copy of the server) gets its keys once, when it
 * starts. An activation changes them in the worker that answered the request;
 * every other worker learns of it here, from the record in the database, at
 * most once every `SYNC_EVERY_MS`, while it is answering something.
 *
 * Nothing here can break a request: `beforeWork` waits only for a worker's
 * first look, for two seconds at most, and never throws. A key that cannot
 * be read is left as it was and tried again.
 */
import { SECRET_CATALOG, findBySecretName } from '../secret-catalog.js';
import { isCurrentActivation, readState } from '../secret-state.js';
import { errorCode } from '../http/error-response.js';
import { checkedWith } from './checks.js';
import { NOT_ACTIVATABLE, readActivationSwitch } from './store.js';

export const SYNC_EVERY_MS = 45_000;
/** How long a worker's first piece of work may wait to be told which keys to use. */
export const FIRST_SYNC_MS = 2_000;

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
  /** secret name → the activation this worker set aside, because the vault holds something newer. */
  const outdated = new Map();
  let running = null;
  let synced = false;
  let lastAt = Number.NEGATIVE_INFINITY;

  const apply = (name, value, version) => {
    env[findBySecretName(name).setting] = value;
    applied.set(name, { version });
  };

  /**
   * The value one record asks for, or null. A key can also be replaced
   * straight in Key Vault, by a script, and no record says so. The newest
   * version is therefore read first: if it is not the one that was judged,
   * the record is about a key nobody uses any more, and is set aside.
   */
  async function valueFor(secret, version, activation) {
    const newest = await reader.read(secret);
    if (newest.version !== activation.judged) {
      outdated.set(secret, activation.at);
      return null;
    }
    return newest.version === version ? newest : reader.read(secret, version);
  }

  async function syncOnce(log) {
    if (!(await readActivationSwitch(store)).enabled) return;
    const records = await readState(store);
    const wanted = new Map();
    for (const { secret } of SECRET_CATALOG) {
      const version = NOT_ACTIVATABLE[secret] ? null : pinnedVersion(records[secret], nowMs());
      if (!version || applied.get(secret)?.version === version) continue;
      const { activation } = records[secret];
      wanted.set(secret, null);
      if (outdated.get(secret) === activation.at) continue;
      try {
        wanted.set(secret, await valueFor(secret, version, activation));
      } catch (error) {
        log?.warn?.(`[secret-activation] one key could not be read (${errorCode(error)})`);
      }
    }
    // Half of a pair is worse than neither: it waits until its other half can be read too.
    const ready = [...wanted].filter(
      ([secret, found]) => found?.value && checkedWith(secret).every((name) => wanted.get(name) !== null)
    );
    // The switch again: it may have been turned off while the keys were read.
    if (!ready.length || !(await readActivationSwitch(store)).enabled) return;
    for (const [secret, { value, version }] of ready) apply(secret, value, version);
  }

  /** Bring this worker up to date now. Callers that need the answer await it; it can throw. */
  function sync(log = null) {
    running ??= syncOnce(log).finally(() => {
      running = null;
      synced = true;
      lastAt = nowMs();
    });
    return running;
  }

  return {
    applied,
    apply,
    sync,
    /**
     * Before each piece of work. A worker that has just started waits for its
     * first look, because Azure may have handed it a key that was refused.
     * After that it looks again at most once per SYNC_EVERY_MS, without waiting.
     */
    async beforeWork(log = null) {
      if (synced && (running || nowMs() - lastAt < SYNC_EVERY_MS)) return;
      const first = !synced;
      const look = sync(log).catch((error) =>
        log?.warn?.(`[secret-activation] sync failed (${errorCode(error)})`)
      );
      if (!first) return;
      let timer;
      const limit = new Promise((resolve) => {
        timer = setTimeout(resolve, FIRST_SYNC_MS);
      });
      await Promise.race([look, limit]);
      clearTimeout(timer);
    },
  };
}
