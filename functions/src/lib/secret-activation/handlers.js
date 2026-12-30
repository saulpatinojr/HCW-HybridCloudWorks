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
import { checkFor, checkedWith } from './checks.js';
import { decide } from './decide.js';
import { OVERTAKEN, endRun, overtakenBy, settle, takeRun } from './settle.js';
import { NOT_ACTIVATABLE, readActivationSwitch, writeActivationSwitch } from './store.js';

const ROLE = 'super_admin';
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

/** Why this key cannot be activated by this request, as an answer, or null. */
async function refusal(store, entry) {
  if (!entry) return refuse(400, 'UNKNOWN_SECRET', 'That name is not a key this site declares.');
  const reason = NOT_ACTIVATABLE[entry.secret];
  if (reason) return refuse(400, 'NOT_ACTIVATABLE', reason);
  return (await readActivationSwitch(store)).enabled ? null : refuse(409, 'ACTIVATION_OFF', OFF);
}

/** `decide`, with a key that could not be read as an outcome like any other. */
async function outcomeOf(deps, name, judged, context) {
  try {
    return await decide(deps, name, judged);
  } catch (error) {
    context?.error?.(`[secret-activation] an activation failed (${errorCode(error)})`);
    return {
      result: 'unreachable',
      sentence:
        error?.status === 404
          ? 'Key Vault has no saved value for this key. Paste one and save it first.'
          : `The saved key could not be read from Key Vault (${errorCode(error)}).`,
      status: null,
    };
  }
}

/** Nothing was written: say why, in the audit trail and to the page. */
async function notSettled({ store }, { name, run, finished, before }, error, context) {
  const overtaken = Object.keys(OVERTAKEN).find((code) => code === error?.overtaken);
  if (overtaken) {
    await finished(before, { result: 'overtaken', reason: overtaken });
    // Best effort: a mark left behind only makes the next try wait two minutes.
    await updateSecretRecords(store, [name], (_name, record) => endRun(record, run.id)).catch(() => {});
    return refuse(409, overtaken, OVERTAKEN[overtaken]);
  }
  // Recorded first, used second: a result that could not be written changed nothing.
  context?.error?.(`[secret-activation] a result could not be recorded (${errorCode(error)})`);
  await finished(before, { result: 'not-recorded' });
  return refuse(500, 'NOT_RECORDED', 'The result could not be recorded, so nothing was changed. Try again in two minutes.');
}

const auditDetails = ({ result, repeated, checked, held, status, values }) => ({
  result,
  repeated: repeated === true,
  checkedByService: checked === true,
  heldPrevious: Boolean(held),
  providerStatus: status ?? null,
  together: Object.keys(values ?? {}),
});

async function activate(deps, request, context) {
  const { guard, store, env, worker, startedAt, now, uuid } = deps;
  const auth = await guard.requireRole(request, ROLE);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const entry = findBySecretName(String(body?.secret ?? ''));
  const refused = await refusal(store, entry);
  if (refused) return refused;
  const name = entry.secret;

  const run = { id: uuid(), at: now() };
  if (!(await takeRun(store, name, run))) {
    return refuse(409, 'ALREADY_RUNNING', 'This key is already being activated. Wait for that to finish.');
  }

  const facts = (record) => ({ env, record, startedAt: startedAt(), activation: { applied: worker.applied } });
  const audit = (action, extra) =>
    recordMutationAudit(store, { action, actor: auth.user, resource: `secret_state:${name}`, context, ...extra });

  // Read before the vault is: a value saved from here on is noticed when the result is written.
  const judged = await readState(store);
  const before = computeSecretState(entry, facts(judged[name] ?? {}));
  await audit('secret_activation_requested', { before: { state: before }, details: { attempt: run.id } });
  const finished = (after, details) =>
    audit('secret_activation_finished', {
      before: { state: before },
      after: { state: after },
      details: { attempt: run.id, ...details },
    });

  const outcome = await outcomeOf(deps, name, judged, context);
  let records;
  try {
    if (!(await readActivationSwitch(store)).enabled) throw overtakenBy('ACTIVATION_OFF');
    records = await settle(deps, { name, run, outcome, judged, actor: actorOf(auth) });
  } catch (error) {
    return notSettled(deps, { name, run, finished, before }, error, context);
  }
  const record = records[name];
  await finished(computeSecretState(entry, facts(record)), auditDetails(outcome));

  return answer(200, {
    success: true,
    activated: outcome.result === 'active',
    result: outcome.result,
    message: outcome.sentence,
    secret: { ...presentSecret(entry, facts(record)), activation: activationFacts(entry, record) },
  });
}
