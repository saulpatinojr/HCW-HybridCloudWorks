/**
 * settle.js — the record of an activation: whose turn it is, what came of
 * it, and why a result was thrown away (ADR 0059). Every write is
 * conditional, through updateSecretRecords.
 */
import { isCurrentActivation, updateSecretRecords } from '../secret-state.js';

/** Longer than an activation can take, so a run that died does not block the next for long. */
export const RUN_LOCK_MS = 120_000;

/** Mark the key as being activated, or say that it already is. */
export async function takeRun(store, name, run) {
  let busy = false;
  await updateSecretRecords(store, [name], (_name, record) => {
    busy = Date.parse(run.at) - Date.parse(record.activationRun?.at ?? '') < RUN_LOCK_MS;
    return busy ? record : { ...record, activationRun: run };
  });
  return !busy;
}

/** Clear the mark, if it is still this run's. */
export const endRun = (record, runId) => {
  const { activationRun, ...rest } = record;
  return activationRun?.id === runId ? rest : record;
};

/** Why a result was thrown away, by the code the page gets with it. */
export const OVERTAKEN = Object.freeze({
  SAVED_MEANWHILE:
    'Another value was saved while this one was being checked, so nothing was changed. Press Activate now again to check the new one.',
  ACTIVATION_OFF: 'Immediate activation was turned off while this key was being checked, so nothing was changed.',
  ALREADY_RUNNING: 'This took too long and another activation of the key took over, so this one changed nothing.',
});

/** Thrown when what was judged is no longer what is saved, so its result must not be written. */
export const overtakenBy = (code) => Object.assign(new Error('An activation was overtaken'), { overtaken: code });

/** Refuse to write a result about a value that is no longer the saved one, or for a run that lost its turn. */
function assertStillCurrent(secret, stored, { name, run, judged }) {
  if ((stored.lastWriteVersion ?? null) !== (judged[secret]?.lastWriteVersion ?? null)) {
    throw overtakenBy('SAVED_MEANWHILE');
  }
  if (secret === name && stored.activationRun?.id !== run.id) throw overtakenBy('ALREADY_RUNNING');
}

/** The record after "no answer". Nothing was learned, so an earlier decision, and what it asks of workers, still stands. */
function withoutVerdict(record, told) {
  const earlier = isCurrentActivation(record) ? record.activation : null;
  const stands = earlier && earlier.result !== 'unreachable';
  return {
    ...record,
    activation: { ...(stands ? earlier : { for: record.lastWriteVersion ?? null, result: 'unreachable' }), ...told },
  };
}

/** The record after a verdict, with the marks the row's light is worked out from. */
function withVerdict(record, activation, status) {
  const { result, checked, sentence, at } = activation;
  const next = { ...record, activation: { for: record.lastWriteVersion ?? null, ...activation, decidedAt: at } };
  if (result !== 'active') return { ...next, lastFailAt: at, lastFailStatus: status, lastFailDetail: sentence };
  return checked ? { ...next, lastOkAt: at } : next;
}

const versionsOf = (keys) =>
  Object.fromEntries(Object.entries(keys).map(([secret, { version }]) => [secret, version]));

/**
 * Write the outcome, then use the values. In that order: a value in use that
 * no record explains would be a key only one worker has.
 */
export async function settle({ store, worker, now }, { name, run, outcome, judged, actor }) {
  const { result, sentence, status = null, checked = false, held = false, values = {}, refused = null } = outcome;
  const told = { sentence, at: now(), by: actor };
  const decision = {
    result,
    // What workers should run, and with which other keys it was judged (worker.js).
    together: versionsOf(values),
    // The vault's newest version of every key judged. Another one there later sets the decision aside.
    judged: versionsOf(refused ?? values),
    held,
    checked,
    ...told,
  };
  const names = [...new Set([name, ...Object.keys(values), ...Object.keys(refused ?? {})])];
  const records = await updateSecretRecords(store, names, (secret, stored) => {
    assertStillCurrent(secret, stored, { name, run, judged });
    const record = secret === name ? endRun(stored, run.id) : stored;
    // The other half of a refused pair, when it is not at fault: judged, so it must not have moved, but not marked.
    if (outcome.repeated || (secret !== name && !values[secret])) return record;
    if (result === 'unreachable') return withoutVerdict(record, told);
    return withVerdict(record, { ...decision, version: values[secret]?.version ?? null }, status);
  });
  worker.take(values, refused);
  return records;
}
