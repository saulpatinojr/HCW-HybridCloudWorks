/**
 * handlers.js — "Activate now": check a saved key with its service, and use
 * it at once (ADR 0059).
 *
 *   POST cms/secrets/activation  { secret }    check one key, then use it
 *   PUT  cms/secrets/activation  { enabled }   the switch, off until turned on
 *
 * Both are `super_admin`, the Keys tab's role. No agent key may call either.
 *
 * ## What each outcome changes
 *
 *   accepted     this worker uses the new value from now on, and the record
 *                tells every other worker to (worker.js)
 *   refused      workers running the old key keep it. The record also tells
 *                workers that start later which older version to use instead:
 *                the newest one the service still accepts
 *   no verdict   nothing. The key stays saved and waiting, as before
 *   overtaken    nothing. Another value was saved, another run took over or
 *                the switch was turned off while the service was being asked
 *
 * Nothing writes to Key Vault. Turning the switch off stops all of it: keys
 * then reach workers as they always did, when a worker starts. The stored
 * keys are the same throughout, so there is nothing to restore.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { errorCode } from '../http/error-response.js';
import { findBySecretName } from '../secret-catalog.js';
import { computeSecretState, isCurrentActivation, presentSecret, readState, updateSecretRecords } from '../secret-state.js';
import { rejectSecretValue } from '../secret-value-rules.js';
import { checkFor, checkedWith } from './checks.js';
import { NOT_ACTIVATABLE, readActivationSwitch, writeActivationSwitch } from './store.js';

const ROLE = 'super_admin';
/** Longer than an activation can take, so a run that died does not block the next for long. */
export const RUN_LOCK_MS = 120_000;

const answer = (status, jsonBody) => ({
  status,
  headers: { 'Cache-Control': 'private, no-store' },
  jsonBody,
});
const refuse = (status, code, error) => answer(status, { success: false, code, error });

const OFF = 'Immediate activation is off. Turn it on at the top of the Keys tab first.';

/** What the Keys tab needs to know about this workflow, one key at a time. */
export function activationFacts(entry, record) {
  const run = isCurrentActivation(record) ? record.activation : null;
  const check = checkFor(entry.secret);
  return {
    available: !NOT_ACTIVATABLE[entry.secret],
    unavailableReason: NOT_ACTIVATABLE[entry.secret] ?? null,
    checkedBy: check?.service ?? null,
    checkedWith: checkedWith(entry.secret),
    // Named one by one, as presentSecret does, so no other field can ride along.
    last: run
      ? { result: run.result, at: run.at, by: run.by, sentence: run.sentence, checked: run.checked === true, held: run.held === true }
      : null,
  };
}

export function createActivationHandlers({
  guard,
  store,
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  reader,
  worker,
  startedAt,
  now = () => new Date().toISOString(),
  uuid = randomUUID,
  runCheck = (check, candidate) => check.run({ env: candidate, fetch: fetchImpl }),
}) {
  const deps = { guard, store, env, reader, worker, startedAt, now, uuid, runCheck };
  return {
    activate: (request, context) => activate(deps, request, context),
    setSwitch: (request, context) => setSwitch(deps, request, context),
  };
}

async function setSwitch({ guard, store, now }, request, context) {
  const auth = await guard.requireRole(request, ROLE);
  if (auth.error) return auth.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.enabled !== 'boolean') return refuse(400, 'BAD_REQUEST', 'enabled must be true or false');
  let change;
  try {
    change = await writeActivationSwitch(store, { enabled: body.enabled, actor: actorOf(auth), nowIso: now() });
  } catch (error) {
    if (!isLostWriteRace(error)) throw error;
    return refuse(409, 'CHANGED', 'The switch was changed by someone else at the same moment. Refresh and try again.');
  }
  await recordMutationAudit(store, {
    action: 'secret_activation_switch',
    actor: auth.user,
    resource: 'admin_config:secret_activation',
    before: { enabled: change.before.enabled },
    after: { enabled: change.after.enabled },
    context,
  });
  return answer(200, { success: true, activation: change.after });
}

const actorOf = (auth) => auth.user?.oid ?? auth.user?.preferred_username ?? 'unknown';

/** Mark the key as being activated, or say that it already is. */
async function takeRun(store, name, run) {
  let busy = false;
  await updateSecretRecords(store, [name], (_name, record) => {
    busy = Date.parse(run.at) - Date.parse(record.activationRun?.at ?? '') < RUN_LOCK_MS;
    return busy ? record : { ...record, activationRun: run };
  });
  return !busy;
}

/** Clear the mark, if it is still this run's. */
const endRun = (record, runId) => {
  const { activationRun, ...rest } = record;
  return activationRun?.id === runId ? rest : record;
};

/** Why a result was thrown away, by the code the page gets with it. */
const OVERTAKEN = Object.freeze({
  SAVED_MEANWHILE:
    'Another value was saved while this one was being checked, so nothing was changed. Press Activate now again to check the new one.',
  ACTIVATION_OFF: 'Immediate activation was turned off while this key was being checked, so nothing was changed.',
  ALREADY_RUNNING: 'This took too long and another activation of the key took over, so this one changed nothing.',
});

/** Thrown when what was judged is no longer what is saved, so its result must not be written. */
const overtakenBy = (code) => Object.assign(new Error('An activation was overtaken'), { overtaken: code });

async function activate(deps, request, context) {
  const { guard, store, env, worker, startedAt, now, uuid } = deps;
  const auth = await guard.requireRole(request, ROLE);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const entry = findBySecretName(String(body?.secret ?? ''));
  if (!entry) return refuse(400, 'UNKNOWN_SECRET', 'That name is not a key this site declares.');
  const name = entry.secret;
  if (NOT_ACTIVATABLE[name]) return refuse(400, 'NOT_ACTIVATABLE', NOT_ACTIVATABLE[name]);
  if (!(await readActivationSwitch(store)).enabled) return refuse(409, 'ACTIVATION_OFF', OFF);

  const run = { id: uuid(), at: now() };
  if (!(await takeRun(store, name, run))) {
    return refuse(409, 'ALREADY_RUNNING', 'This key is already being activated. Wait for that to finish.');
  }

  const lights = (record) =>
    computeSecretState(entry, { env, record, startedAt: startedAt(), activation: { applied: worker.applied } });
  const audit = (action, extra) =>
    recordMutationAudit(store, { action, actor: auth.user, resource: `secret_state:${name}`, context, ...extra });

  // Read before the vault is: a value saved from here on is noticed when the result is written.
  const judged = await readState(store);
  const before = lights(judged[name] ?? {});
  await audit('secret_activation_requested', { before: { state: before }, details: { attempt: run.id } });

  let outcome;
  try {
    outcome = await decide(deps, name, judged);
  } catch (error) {
    context?.error?.(`[secret-activation] an activation failed (${errorCode(error)})`);
    outcome = {
      result: 'unreachable',
      sentence:
        error?.status === 404
          ? 'Key Vault has no saved value for this key. Paste one and save it first.'
          : `The saved key could not be read from Key Vault (${errorCode(error)}).`,
      status: null,
    };
  }

  let records;
  try {
    if (!(await readActivationSwitch(store)).enabled) throw overtakenBy('ACTIVATION_OFF');
    records = await settle(deps, { name, run, outcome, judged, actor: actorOf(auth) });
  } catch (error) {
    const overtaken = Object.keys(OVERTAKEN).find((code) => code === error?.overtaken);
    if (overtaken) {
      await audit('secret_activation_finished', {
        before: { state: before },
        after: { state: before },
        details: { attempt: run.id, result: 'overtaken', reason: overtaken },
      });
      // Best effort: a mark left behind only makes the next try wait two minutes.
      await updateSecretRecords(store, [name], (_name, record) => endRun(record, run.id)).catch(() => {});
      return refuse(409, overtaken, OVERTAKEN[overtaken]);
    }
    // Recorded first, used second: a result that could not be written changed nothing.
    context?.error?.(`[secret-activation] a result could not be recorded (${errorCode(error)})`);
    await audit('secret_activation_finished', {
      before: { state: before },
      after: { state: before },
      details: { attempt: run.id, result: 'not-recorded' },
    });
    return refuse(500, 'NOT_RECORDED', 'The result could not be recorded, so nothing was changed. Try again in two minutes.');
  }
  const record = records[name];
  const after = lights(record);
  await audit('secret_activation_finished', {
    before: { state: before },
    after: { state: after },
    details: {
      attempt: run.id,
      result: outcome.result,
      repeated: outcome.repeated === true,
      checkedByService: outcome.checked === true,
      heldPrevious: Boolean(outcome.held),
      providerStatus: outcome.status ?? null,
      together: Object.keys(outcome.values ?? {}),
    },
  });

  return answer(200, {
    success: true,
    activated: outcome.result === 'active',
    result: outcome.result,
    message: outcome.sentence,
    secret: {
      ...presentSecret(entry, { env, record, startedAt: startedAt(), activation: { applied: worker.applied } }),
      activation: activationFacts(entry, record),
    },
  });
}

/**
 * Read the saved value, and that of any key it is checked together with, and
 * ask the service about them as one. Changes nothing. `values` maps each
 * secret to the `{ value, version }` workers should run: the saved ones when
 * accepted, older ones when refused and there are some to fall back on.
 */
async function decide(deps, name, records) {
  const started = Date.now();
  const { env, reader, runCheck } = deps;
  const partners = checkedWith(name);
  const saved = { [name]: await reader.read(name) };
  for (const partner of partners) {
    try {
      saved[partner] = await reader.read(partner);
    } catch (error) {
      // Never saved: the check itself says that it is missing.
      if (error?.status !== 404) throw error;
    }
  }

  const record = records[name] ?? {};
  const current = isCurrentActivation(record) ? record.activation : null;
  // A failure seen since then is a reason to ask again, not to repeat "accepted".
  const failedSince = Date.parse(record.lastFailAt ?? '') > Date.parse(current?.decidedAt ?? '');
  const same = Object.entries(saved).every(([secret, { version }]) => current?.together?.[secret] === version);
  if (current?.result === 'active' && same && !failedSince) {
    // Pressed twice, or by two people: the same answer, and the service is not asked again.
    return { ...current, status: null, repeated: true, values: saved };
  }

  const check = checkFor(name);
  const shape = rejectSecretValue(saved[name].value);
  if (!check) {
    return shape
      ? { result: 'rejected', sentence: `The saved key cannot be right: ${shape}.`, status: null }
      : {
          result: 'active',
          checked: false,
          values: saved,
          sentence: 'In use now. No service can confirm this one, so only its shape was checked.',
          status: null,
        };
  }
  const verdict = shape
    ? { outcome: 'rejected', sentence: `The saved key cannot be right: ${shape}.`, status: null }
    : await runCheck(check, withValues(env, saved));
  if (verdict.outcome === 'valid') {
    return { result: 'active', checked: true, values: saved, sentence: `${verdict.sentence} In use now.`, status: null };
  }
  if (verdict.outcome !== 'rejected') {
    return {
      result: 'unreachable',
      status: verdict.status,
      sentence: `${verdict.sentence} Nothing was changed. ${verdict.outcome === 'incomplete' ? 'Save what is missing, then try again.' : 'Try again in a few minutes.'}`,
    };
  }
  const held = await olderToHold(deps, check, name, saved, started);
  return {
    result: 'rejected',
    status: verdict.status,
    values: held?.values ?? {},
    refused: saved,
    held: Boolean(held),
    sentence: `${verdict.sentence} ${heldSentence(held)} ${
      partners.length
        ? `It is checked together with ${partners.join(' and ')}: if you are replacing both, save both, then activate.`
        : 'Paste a correct key and save it.'
    }`,
  };
}

function heldSentence(held) {
  if (!held) return 'A server that is running keeps the key it has.';
  return held.works
    ? 'The site goes on using an earlier key, which still works.'
    : 'A server that is running keeps the key it has. One that starts later uses an earlier key, which could not be checked just now.';
}

const withValues = (env, values) => ({
  ...env,
  ...Object.fromEntries(Object.entries(values).map(([secret, { value }]) => [findBySecretName(secret).setting, value])),
});

/** How far back to look for a key that works, and when to stop starting new checks (the edge gives up at 100 s). */
const OLDER_VERSIONS = 5;
const MAX_TRIES = 8;
const LAST_TRY_MS = 45_000;

/** Steps back to try, nearest first: [1], [2] … for one key; [1,0], [0,1], [1,1] … for a pair. */
function stepsBack(lengths) {
  let all = [[]];
  for (const length of lengths) {
    all = all.flatMap((steps) => Array.from({ length }, (_, step) => [...steps, step]));
  }
  const total = (steps) => steps.reduce((sum, step) => sum + step, 0);
  // Of two equally near, the pressed key steps back first: it is the likelier wrong one.
  return all.filter(total).sort((a, b) => total(a) - total(b) || b[0] - a[0]);
}

/**
 * The older versions to use instead of refused ones: the nearest the service
 * accepts. When it stops answering, the one it could not judge, marked
 * `works: false`: a worker takes that only in place of the refused key
 * itself. Null when there is none. Only keys that step back are in `values`.
 */
async function olderToHold({ env, reader, runCheck }, check, name, refused, started) {
  try {
    const names = Object.keys(refused);
    const versions = {};
    for (const secret of names) {
      const older = await reader.olderVersions(secret, refused[secret].version);
      versions[secret] = [refused[secret].version, ...older.slice(0, OLDER_VERSIONS)];
    }
    const found = new Map();
    const read = async (secret, version) => {
      const key = `${secret}/${version}`;
      if (!found.has(key)) found.set(key, await reader.read(secret, version));
      return found.get(key);
    };
    const tries = stepsBack(names.map((secret) => versions[secret].length)).slice(0, MAX_TRIES);
    for (const steps of tries) {
      if (Date.now() - started > LAST_TRY_MS) return null;
      const candidate = {};
      for (const [index, secret] of names.entries()) {
        candidate[secret] = steps[index] ? await read(secret, versions[secret][steps[index]]) : refused[secret];
      }
      const { outcome } = await runCheck(check, withValues(env, candidate));
      if (outcome === 'rejected') continue;
      const values = Object.fromEntries(names.filter((_, index) => steps[index]).map((secret) => [secret, candidate[secret]]));
      return { values, works: outcome === 'valid' };
    }
    return null;
  } catch {
    // Holding an older key is a bonus. Failing to must not hide that the new one was refused.
    return null;
  }
}

/** Refuse to write a result about a value that is no longer the saved one, or for a run that lost its turn. */
function assertStillCurrent(secret, stored, { name, run, judged }) {
  if ((stored.lastWriteVersion ?? null) !== (judged[secret]?.lastWriteVersion ?? null)) {
    throw overtakenBy('SAVED_MEANWHILE');
  }
  if (secret === name && stored.activationRun?.id !== run.id) throw overtakenBy('ALREADY_RUNNING');
}

/**
 * Write the outcome, then use the values. In that order: a value in use that
 * no record explains would be a key only one worker has.
 */
async function settle({ store, worker, now }, { name, run, outcome, judged, actor }) {
  const { result, sentence, status = null, checked = false, held = false, values = {}, refused = null } = outcome;
  const turn = { name, run, judged };
  const at = now();
  const versionsOf = (keys) => Object.fromEntries(Object.entries(keys).map(([secret, { version }]) => [secret, version]));
  const together = versionsOf(values);
  const names = [...new Set([name, ...Object.keys(values), ...Object.keys(refused ?? {})])];
  const records = await updateSecretRecords(store, names, (secret, stored) => {
    assertStillCurrent(secret, stored, turn);
    const record = secret === name ? endRun(stored, run.id) : stored;
    // The other half of a refused pair, when it is not at fault: judged, so it must not have moved, but not marked.
    if (outcome.repeated || (secret !== name && !values[secret])) return record;
    if (result === 'unreachable') {
      // Nothing was learned, so an earlier decision, and what it asks of workers, still stands.
      const earlier = isCurrentActivation(record) ? record.activation : null;
      const told = { sentence, at, by: actor };
      if (earlier && earlier.result !== 'unreachable') return { ...record, activation: { ...earlier, ...told } };
      return { ...record, activation: { for: record.lastWriteVersion ?? null, result, ...told } };
    }
    const next = {
      ...record,
      activation: {
        for: record.lastWriteVersion ?? null,
        result,
        // What workers should run, and with which other keys it was judged (worker.js).
        version: values[secret]?.version ?? null,
        together,
        // The vault's newest version of every key judged. Another one there later sets the decision aside.
        judged: versionsOf(refused ?? values),
        held,
        checked,
        sentence,
        at,
        decidedAt: at,
        by: actor,
      },
    };
    if (result === 'active') return checked ? { ...next, lastOkAt: at } : next;
    return { ...next, lastFailAt: at, lastFailStatus: status, lastFailDetail: sentence };
  });
  worker.take(values, refused);
  return records;
}
