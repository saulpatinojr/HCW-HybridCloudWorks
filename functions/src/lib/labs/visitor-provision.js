/**
 * labs/visitor-provision.js — making the lab of a visitor session whose record
 * is written (visitor-start.js; visitor-session.js has the header that
 * explains the sessions): check the place's account, make the workspace, make
 * the visitor's key, and save the session as active.
 */
import { recordLabStart, safeLogCode } from './lab-starts.js';
import { readVisitorAccount, requireEmptyAccount } from './visitor-account.js';
import { createVisitorWorkspace } from './visitor-coder.js';
import { createVisitorKey } from './visitor-key.js';
import {
  DOOR_CODES,
  placeConfig,
  SESSION_STATUS,
  VISITOR_DOC_TTL_SECONDS,
  VISITOR_SESSION_DURATION_MS,
} from './visitor-model.js';
import { DAILY_CAP_REFUND } from './visitor-refunds.js';
import { doorRefusal, jsonResponse, sessionBody } from './visitor-routes.js';
import { errorKind } from './visitor-session.js';
import { noteUnfinishedStart } from './visitor-start-note.js';

/** A plain refusal: a 4xx answer other than 408 (a timeout, after which the thing may exist). */
export const plainRefusal = (status) => Number.isInteger(status) && status >= 400 && status < 500 && status !== 408;

/** A start that failed after its record was written: noted for the sweep, and answered 502. */
async function startFailed(start, held, { step, kind, left }) {
  const { context } = start;
  // The step and the kind only: never Coder's text (#1403, item 9).
  context?.error?.(`visitor-session: a start failed at ${step} (${kind})`);
  await noteUnfinishedStart(start.store, held, { left, nowMs: start.clock(), context, saveOver: start.saveOver });
  return doorRefusal(DOOR_CODES.coder_unavailable, 502);
}

/**
 * Do one step of a start, and say what a failure of it leaves in Coder:
 * `{ value }`, or `{ failure }` for `startFailed`.
 */
async function step(name, work, leftAfter) {
  try {
    return { value: await work() };
  } catch (error) {
    return { failure: { step: name, kind: errorKind(error), left: leftAfter(error) } };
  }
}

const NOTHING_MADE = () => ({ noWorkspace: true });

/**
 * The Coder half: the account, the workspace, the key, in that order, each
 * only when the one before it worked. A workspace Coder refused outright was
 * not made; one it gave no clear answer about may have been, and is looked up
 * by name. A key that failed leaves the workspace's id and the key's name, so
 * a session whose key could not be made is cleaned up like any other.
 */
async function makeInCoder(start, held, expiresAtMs) {
  const { fetchImpl, clock } = start;
  const place = placeConfig(start.config, held.slot);
  const account = await step('the visitor account', () => readVisitorAccount(fetchImpl, place), NOTHING_MADE);
  if (account.failure) return account;
  const empty = await step('the visitor account’s workspaces', () => requireEmptyAccount(fetchImpl, place), NOTHING_MADE);
  if (empty.failure) return empty;
  const made = await step(
    'the workspace',
    () =>
      createVisitorWorkspace(fetchImpl, place, {
        userId: account.value.id,
        workspaceName: held.workspaceName,
        labId: held.labId,
      }),
    (error) => (plainRefusal(error?.statusCode) ? NOTHING_MADE() : { noKey: true })
  );
  if (made.failure) return made;
  const { workspace, accessUrl } = made.value;
  const key = await step(
    'the visitor key',
    () => createVisitorKey(fetchImpl, place, { sessionId: held.id, workspaceId: workspace.id, expiresAtMs, nowMs: clock() }),
    () => ({ workspaceId: workspace.id })
  );
  return key.failure ? key : { value: { workspaceId: workspace.id, accessUrl, ...key.value } };
}

/** Make the lab, save the session as active, and answer the visitor with its address and its key. */
export async function provisionLab(start, held) {
  const expiresAtMs = start.nowMs + VISITOR_SESSION_DURATION_MS;
  const made = await makeInCoder(start, held, expiresAtMs);
  if (made.failure) return startFailed(start, held, made.failure);
  const { key, ...lab } = made.value;
  const active = activeRecord(held, lab, new Date(expiresAtMs).toISOString());
  try {
    await start.saveOver(start.store, active);
  } catch (error) {
    // Coder made everything and the session could not be saved: the visitor is
    // told nothing ran, and the note gives the sweep both ids (#1403, item 2).
    // A 412 means the sweep has already taken the record (the lease ran out),
    // and the note is refused the same way; either way the sweep has what it needs.
    const { workspaceId, keyId } = lab;
    return startFailed(start, held, { step: 'saving the session', kind: errorKind(error), left: { workspaceId, keyId } });
  }
  await countLabStart(start);
  return startedAnswer(active, key, start.clock());
}

/**
 * The one answer that carries the visitor's key (ADR 0065). It is not in the
 * record, so neither the status route nor a second start can give it again.
 */
function startedAnswer(active, key, nowMs) {
  // How long the browser may keep it: what is left of the session, by this server's clock and not the browser's.
  const keySeconds = Math.max(1, Math.floor((Date.parse(active.expiresAt) - nowMs) / 1000));
  return jsonResponse({ ...sessionBody(active), key, keySeconds }, 201);
}

/** The running session's record: what the start wrote first, without its lease and its clean-up fields, and what Coder gave. */
function activeRecord(held, { workspaceId, accessUrl, keyId }, expiresAt) {
  return {
    id: held.id,
    type: held.type,
    status: SESSION_STATUS.active,
    clientHash: held.clientHash,
    labId: held.labId,
    workspaceId,
    workspaceName: held.workspaceName,
    keyId,
    accessUrl,
    slot: held.slot,
    dailyCap: held.dailyCap,
    dailyCapRefund: DAILY_CAP_REFUND.spent,
    createdAt: held.createdAt,
    expiresAt,
    ttl: VISITOR_DOC_TTL_SECONDS,
    ...(held._etag ? { _etag: held._etag } : {}),
  };
}

/**
 * The start is real from here: count it, once, as plain per-lab-per-day
 * numbers (lab-starts.js). The day is read from a fresh clock reading,
 * not from `nowMs`: Turnstile and the Coder calls took time, and a
 * start that finished after UTC midnight belongs to the new day. The
 * session's own timestamps stay as they were. A counter fault is logged
 * by code only and never reaches the visitor, whose session already
 * exists.
 */
async function countLabStart(start) {
  const { context } = start;
  try {
    const counted = await recordLabStart(start.store, { labId: start.labId, nowMs: start.clock() });
    if (!counted.counted) {
      context?.error?.(`visitor-session: lab start not counted (${counted.reason})`);
    }
  } catch (err) {
    context?.error?.(`visitor-session: lab start not counted (${safeLogCode(err)})`);
  }
}
