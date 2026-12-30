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
  const { result, version, decidedAt } = record.activation;
  if (typeof version !== 'string' || !version) return null;
  if (result === 'rejected') return version;
  if (result !== 'active') return null;
  return nowMs - Date.parse(decidedAt ?? '') < ACTIVE_PIN_MS ? version : null;
}

/**
 * What one decision asks of a worker: `{ values, refused }`, or null when it
 * no longer holds. It holds while every key it covers is still the one that
 * was judged, in the record and in the vault. A key can be replaced straight
 * in Key Vault, by a script, and no record says so.
 */
async function wantedBy(reader, activation, records, nowMs) {
  const values = {};
  const newest = {};
  // Every key that was judged, the half of a pair that was not at fault included.
  for (const [name, version] of Object.entries(activation.judged)) {
    newest[name] = await reader.read(name);
    if (newest[name].version !== version) return null;
  }
  for (const [name, version] of Object.entries(activation.together)) {
    if (pinnedVersion(records[name], nowMs) !== version) return null;
    values[name] = newest[name].version === version ? newest[name] : await reader.read(name, version);
    if (!values[name].value) return null;
  }
  return { values, refused: activation.result === 'rejected' ? newest : null };
}

/** The decisions a worker has not dealt with yet: `[{ secret, activation }]`. */
function undealt(records, { applied, settled }, nowMs) {
  return SECRET_CATALOG.filter(({ secret }) => !NOT_ACTIVATABLE[secret])
    .map(({ secret }) => ({ secret, version: pinnedVersion(records[secret], nowMs), activation: records[secret]?.activation }))
    .filter(
      ({ secret, version, activation }) =>
        version && applied.get(secret)?.version !== version && settled.get(secret) !== activation.decidedAt
    );
}

/**
 * Put `values` (secret → `{ value, version }`) into a worker, all of them or
 * none. When they stand in for values a service refused, only a worker that
 * runs one of the refused ones needs them: any other key a worker has is
 * left alone.
 */
function takeInto({ env, applied }, values, refused) {
  const settingOf = (name) => findBySecretName(name).setting;
  const needed =
    !refused ||
    Object.entries(values).some(
      ([name, { version }]) => version !== refused[name]?.version && env[settingOf(name)] === refused[name]?.value
    );
  if (!needed) return;
  for (const [name, { value, version }] of Object.entries(values)) {
    env[settingOf(name)] = value;
    applied.set(name, { version });
  }
}

/** One look at the record: read what it asks for, then use all of it at once. */
async function syncOnce({ store, reader, nowMs, keys }, log) {
  if (!(await readActivationSwitch(store)).enabled) return;
  const records = await readState(store);
  const wanted = [];
  for (const { secret, activation } of undealt(records, keys, nowMs())) {
    try {
      wanted.push({ secret, activation, found: await wantedBy(reader, activation, records, nowMs()) });
    } catch (error) {
      log?.warn?.(`[secret-activation] one key could not be read (${errorCode(error)})`);
    }
  }
  // The switch again: it may have been turned off while the keys were read.
  if (!wanted.length || !(await readActivationSwitch(store)).enabled) return;
  for (const { secret, activation, found } of wanted) {
    if (found) takeInto(keys, found.values, found.refused);
    keys.settled.set(secret, activation.decidedAt);
  }
}

/** `work`, or two seconds, whichever ends first. */
function forAMoment(work) {
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(resolve, FIRST_SYNC_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 * @param {Record<string, string|undefined>} deps.env the worker's own environment
 * @param {{ read: Function }} deps.reader
 * @param {() => number} [deps.nowMs]
 */
export function createWorkerKeys({ store, env, reader, nowMs = Date.now }) {
  const keys = {
    env,
    /** secret name → { version } this worker was given by an activation. */
    applied: new Map(),
    /** secret name → the decision this worker has dealt with, whatever came of it. */
    settled: new Map(),
  };
  let running = null;
  let firstLook = null;
  let lastAt = Number.NEGATIVE_INFINITY;

  /** Bring this worker up to date now. Callers that need the answer await it; it can throw. */
  function sync(log = null) {
    running ??= syncOnce({ store, reader, nowMs, keys }, log).finally(() => {
      running = null;
      lastAt = nowMs();
    });
    return running;
  }
  const look = (log) =>
    sync(log).catch((error) => log?.warn?.(`[secret-activation] sync failed (${errorCode(error)})`));

  return {
    applied: keys.applied,
    take: (values, refused = null) => takeInto(keys, values, refused),
    sync,
    /**
     * Before each piece of work. A worker that has just started waits for its
     * first look, because Azure may have handed it a key that was refused.
     * After that it looks again at most once per SYNC_EVERY_MS, without waiting.
     */
    async beforeWork(log = null) {
      if (!firstLook) firstLook = forAMoment(look(log));
      else if (!running && nowMs() - lastAt >= SYNC_EVERY_MS) look(log);
      // Shared by everything that arrives in the first moments, and over in two seconds for all of it.
      await firstLook;
    },
  };
}
