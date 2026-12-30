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
 *                workers that start later to use the last version the service
 *                accepted (or the one before the refused one), unless the
 *                service refuses that too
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
 * Read the saved value (and any saved value it is checked together with), and
 * ask the service. Changes nothing. `values` maps each secret to the
 * `{ value, version }` workers should run: the new ones when accepted, the
 * ones before them when refused and those still pass.
 */
async function decide({ env, reader, worker, startedAt, runCheck }, name, records) {
  const newest = await reader.read(name);
  const shape = rejectSecretValue(newest.value);
  if (shape) return { result: 'rejected', sentence: `The saved key cannot be right: ${shape}.`, status: null };

  const record = records[name] ?? {};
  const current = isCurrentActivation(record) ? record.activation : null;
  // A failure seen since then is a reason to ask again, not to repeat "accepted".
  const failedSince = Date.parse(record.lastFailAt ?? '') > Date.parse(current?.at ?? '');
  if (current?.result === 'active' && current.version === newest.version && !failedSince) {
    // Pressed twice, or by two people: the same answer, and the service is not asked again.
    return { ...current, status: null, repeated: true, values: { [name]: newest } };
  }

  const values = { [name]: newest };
  const partners = checkedWith(name);
  for (const partner of partners) {
    if (!isWaiting({ env, worker, startedAt }, partner, records[partner] ?? {})) continue;
    values[partner] = await reader.read(partner);
  }

  const check = checkFor(name);
  if (!check && partners.some((partner) => !values[partner])) {
    return {
      result: 'unreachable',
      status: null,
      sentence: `This key only works together with ${partners.join(' and ')}, and no new value of that is waiting. Nothing was changed. Save both, then activate.`,
    };
  }
  if (!check) {
    return {
      result: 'active',
      checked: false,
      values,
      sentence: 'In use now. No service can confirm this one, so only its shape was checked.',
      status: null,
    };
  }
  const verdict = await runCheck(check, withValues(env, values));
  if (verdict.outcome === 'valid') {
    return { result: 'active', checked: true, values, sentence: `${verdict.sentence} In use now.`, status: null };
  }
  if (verdict.outcome !== 'rejected') {
    return {
      result: 'unreachable',
      status: verdict.status,
      sentence: `${verdict.sentence} Nothing was changed. ${verdict.outcome === 'incomplete' ? 'Save what is missing, then try again.' : 'Try again in a few minutes.'}`,
    };
  }
  const held = await previousToHold({ env, reader, runCheck }, check, values, records);
  return {
    result: 'rejected',
    status: verdict.status,
    values: held?.values ?? {},
    refused: values,
    held: Boolean(held),
    heldWorks: held?.works === true,
    sentence: `${verdict.sentence} ${
      held
        ? `The site goes on using the previous key, ${held.works ? 'which still works' : 'which could not be checked just now'}.`
        : 'A server that is running keeps the key it has.'
    } ${
      partners.length
        ? `It is checked together with ${partners.join(' and ')}: if you are replacing both, save both, then activate.`
        : 'Paste a correct key and save it.'
    }`,
  };
}

/**
 * Whether a partner's saved value is not the one in use, so it must be judged
 * together with this one: just saved, or refused earlier because its other
 * half had not been replaced yet.
 */
function isWaiting({ env, worker, startedAt }, partner, record) {
  if (NOT_ACTIVATABLE[partner]) return false;
  if (isCurrentActivation(record) && record.activation.result === 'rejected') return true;
  const activation = { applied: worker.applied };
  return computeSecretState(findBySecretName(partner), { env, record, startedAt: startedAt(), activation }) === 'pending';
}

const withValues = (env, values) => ({
  ...env,
  ...Object.fromEntries(Object.entries(values).map(([secret, { value }]) => [findBySecretName(secret).setting, value])),
});

/**
 * What to hold instead of the refused values: the last versions the service
 * accepted, or the ones saved just before. Null when the service refuses
 * those too, or there are none. When it gives no answer they are held all the
 * same (`works: false`), because the only other choice is a key it refused.
 */
async function previousToHold({ env, reader, runCheck }, check, refused, records) {
  try {
    const values = {};
    for (const [secret, { version }] of Object.entries(refused)) {
      const accepted = records[secret]?.acceptedVersion ?? null;
      const older = accepted && accepted !== version ? accepted : await reader.previousVersion(secret, version);
      if (!older) return null;
      values[secret] = await reader.read(secret, older);
    }
    const { outcome } = await runCheck(check, withValues(env, values));
    return ['valid', 'unreachable'].includes(outcome) ? { values, works: outcome === 'valid' } : null;
  } catch {
    // Holding the old key is a bonus. Failing to must not hide that the new one was refused.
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
  const { result, sentence, status = null, checked = false, held = false, values = {} } = outcome;
  const turn = { name, run, judged };
  if (outcome.repeated) {
    const records = await updateSecretRecords(store, [name], (secret, record) => {
      assertStillCurrent(secret, record, turn);
      return endRun(record, run.id);
    });
    worker.apply(name, values[name].value, values[name].version);
    return records;
  }
  const at = now();
  const refused = outcome.refused ?? {};
  const proven = result === 'active' ? checked : outcome.heldWorks === true;
  const names = [...new Set([name, ...Object.keys(values), ...Object.keys(refused)])];
  const records = await updateSecretRecords(store, names, (secret, stored) => {
    assertStillCurrent(secret, stored, turn);
    const record = secret === name ? endRun(stored, run.id) : stored;
    const previous = isCurrentActivation(record) ? record.activation : null;
    // No verdict replaces no verdict: an earlier refusal, and the key held for it, still stand.
    const kept = result === 'unreachable' && previous?.result === 'rejected' ? previous : null;
    const version = values[secret]?.version ?? kept?.version ?? null;
    const next = {
      ...record,
      // Outlives the next save, so two bad pastes in a row still lead back to a key that works.
      ...(proven && values[secret] ? { acceptedVersion: version } : {}),
      activation: {
        for: record.lastWriteVersion ?? null,
        result: kept ? 'rejected' : result,
        version,
        // The vault's newest version when this was decided; worker.js compares it.
        judged: (refused[secret] ?? values[secret])?.version ?? kept?.judged ?? null,
        held: kept ? kept.held === true : held,
        checked,
        sentence,
        at,
        by: actor,
      },
    };
    if (result === 'active' && checked) return { ...next, lastOkAt: at };
    if (result === 'rejected') return { ...next, lastFailAt: at, lastFailStatus: status, lastFailDetail: sentence };
    return next;
  });
  for (const [secret, { value, version }] of Object.entries(values)) worker.apply(secret, value, version);
  return records;
}
