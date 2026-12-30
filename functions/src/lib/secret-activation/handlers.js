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
 *   refused      workers running the old key keep it. If the version before
 *                the refused one still passes the same check, the record also
 *                tells workers that start later to use that one
 *   no verdict   nothing. The key stays saved and waiting, as before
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

  const before = lights((await readState(store))[name] ?? {});
  await audit('secret_activation_requested', { before: { state: before }, details: { attempt: run.id } });

  let outcome;
  try {
    outcome = await decide(deps, name);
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
    records = await settle(deps, { name, run, outcome, actor: actorOf(auth) });
  } catch (error) {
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
async function decide({ store, env, reader, worker, startedAt, runCheck }, name) {
  const records = await readState(store);
  const newest = await reader.read(name);
  const shape = rejectSecretValue(newest.value);
  if (shape) return { result: 'rejected', sentence: `The saved key cannot be right: ${shape}.`, status: null };

  const record = records[name] ?? {};
  const current = isCurrentActivation(record) ? record.activation : null;
  if (current?.result === 'active' && current.version === newest.version) {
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
  const held = await previousThatWorks({ env, reader, runCheck }, check, values);
  return {
    result: 'rejected',
    status: verdict.status,
    values: held ?? {},
    held: Boolean(held),
    sentence: `${verdict.sentence} ${
      held
        ? 'The site goes on using the previous key, which still works.'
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

/** The versions before the refused ones, if the service still accepts them; else null. */
async function previousThatWorks({ env, reader, runCheck }, check, refused) {
  try {
    const previous = {};
    for (const [secret, { version }] of Object.entries(refused)) {
      const older = await reader.previousVersion(secret, version);
      if (!older) return null;
      previous[secret] = await reader.read(secret, older);
    }
    return (await runCheck(check, withValues(env, previous))).outcome === 'valid' ? previous : null;
  } catch {
    // Holding the old key is a bonus. Failing to must not hide that the new one was refused.
    return null;
  }
}

/**
 * Write the outcome, then use the values. In that order: a value in use that
 * no record explains would be a key only one worker has.
 */
async function settle({ store, worker, now }, { name, run, outcome, actor }) {
  const { result, sentence, status = null, checked = false, held = false, values = {} } = outcome;
  if (outcome.repeated) {
    const records = await updateSecretRecords(store, [name], (_name, record) => endRun(record, run.id));
    worker.apply(name, values[name].value, values[name].version);
    return records;
  }
  const at = now();
  const names = [...new Set([name, ...Object.keys(values)])];
  const records = await updateSecretRecords(store, names, (secret, stored) => {
    const record = secret === name ? endRun(stored, run.id) : stored;
    const previous = isCurrentActivation(record) ? record.activation : null;
    // No verdict replaces no verdict: an earlier refusal, and the key held for it, still stand.
    const kept = result === 'unreachable' && previous?.result === 'rejected' ? previous : null;
    const next = {
      ...record,
      activation: {
        for: record.lastWriteVersion ?? null,
        result: kept ? 'rejected' : result,
        version: values[secret]?.version ?? kept?.version ?? null,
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
