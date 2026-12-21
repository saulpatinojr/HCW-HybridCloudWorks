/**
 * agentic/worker-guard.js — who may call the four worker routes (ADR 0052,
 * section 5; job contract, section 3).
 *
 * A separate guard, disjoint from every other one: an admin sign-in, an
 * agent key or a developer key does not pass here, and a worker token passes
 * nowhere else (none of the other guards accepts its `hcwaw_` shape). The
 * route-inventory test mocks this module by name, so a route that uses it
 * counts as guarded there.
 *
 * The checks, in order; a refusal at any of them reads nothing further:
 *
 *   1. `Authorization: Bearer` holds `hcwaw_` and exactly 43 base64url
 *      characters. Anything else is 401 without a database read.
 *   2. The token's SHA-256 names a record in `admin_config`
 *      (`agentic-worker-token-<hex>`), read with one point read. None is 401.
 *   3. The stored hash matches, compared with timingSafeEqual. Else 401.
 *   4. The record's `expiresAt` has not passed. Else 401.
 *   5. The token is under 30 requests a minute, counted in one counter
 *      document per worker per minute, as agent keys are counted. Over it is
 *      429 with Retry-After.
 *
 * Every 401 says the same sentence, so an answer never tells which check
 * failed. The log line names one fixed code and nothing else: no token, no
 * hash, no worker. No cache: deleting the record revokes the token on the
 * next request.
 */
import { ADMIN_CONFIG_PARTITION, createDoc, incrementIf, readDoc, replaceDocIfMatch } from '../cosmos-client.js';
import { enforceSubmissionQuota } from '../submissions.js';
import {
  RATE_LIMIT_PER_MIN,
  hashWorkerToken,
  isExpired,
  isWorkerId,
  looksLikeWorkerToken,
  secondsToNextMinute,
  tokenRecordId,
  workerHashMatches,
  workerQuotaKey,
  workerTokenFrom,
} from './tokens.js';

const json = (status, body, headers = {}) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  body: JSON.stringify(body),
});

const UNAUTHENTICATED = () =>
  json(401, { error: 'unauthenticated', message: 'A valid worker token is required.' });

/** One content-free line: the guard and a code from the fixed list. */
const note = (log, code) => {
  try {
    log?.warn?.(`agentic-worker-guard: ${code}`);
  } catch {
    // A log sink that throws changes nothing about the answer.
  }
};

async function authenticate({ store, now, log, limit }, request) {
  const token = workerTokenFrom(request);
  if (!looksLikeWorkerToken(token)) return { worker: null, error: UNAUTHENTICATED() };

  const hash = hashWorkerToken(token);
  const record = await store.readDoc('admin_config', tokenRecordId(hash), ADMIN_CONFIG_PARTITION);
  if (!record || record.id !== tokenRecordId(hash) || !workerHashMatches(token, record.hash) || !isWorkerId(record.workerId)) {
    note(log, 'token-refused');
    return { worker: null, error: UNAUTHENTICATED() };
  }
  const nowMs = now();
  if (isExpired(record, nowMs)) {
    note(log, 'token-expired');
    return { worker: null, error: UNAUTHENTICATED() };
  }
  try {
    await enforceSubmissionQuota(store, workerQuotaKey(nowMs, record.workerId), { now: nowMs, limit });
  } catch (error) {
    if (error?.code !== 'SUBMISSION_RATE_LIMIT') throw error;
    note(log, 'rate-limited');
    return {
      worker: null,
      error: json(
        429,
        { error: 'rate-limited', message: `At most ${limit} requests a minute.` },
        { 'Retry-After': String(secondsToNextMinute(nowMs)) }
      ),
    };
  }
  return { worker: { workerId: record.workerId }, error: null };
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function, incrementIf: Function, createDoc: Function, replaceDocIfMatch: Function }} deps.store
 * @param {() => number} [deps.now] epoch milliseconds
 * @param {{ warn?: Function }} [deps.log]
 * @param {number} [deps.limit]
 */
export function createAgenticWorkerGuard({ store, now = Date.now, log = console, limit = RATE_LIMIT_PER_MIN }) {
  if (!store) throw new Error('createAgenticWorkerGuard requires a store');
  const deps = { store, now, log, limit };
  return { authenticate: (request) => authenticate(deps, request) };
}

let guard = null;

/** The production composition: the real client. Lazy, like the other guards. */
export function getAgenticWorkerGuard() {
  guard ||= createAgenticWorkerGuard({ store: { readDoc, incrementIf, createDoc, replaceDocIfMatch } });
  return guard;
}

/** Test seam. */
export function resetAgenticWorkerGuard() {
  guard = null;
}
