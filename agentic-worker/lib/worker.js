/**
 * The worker's loop (the job contract, section 6), one job at a time:
 *
 *  1. Ask the local model server whether it is up. If it is not, take no job: a
 *     job taken now would only fail with model-unreachable, and a failed job is
 *     not tried again. Wait, and ask again.
 *  2. `POST /claim`. On 204 (nothing to do) wait 30 seconds, or 2 minutes after
 *     ten empty answers in a row, and go to 1.
 *  3. On 200, time the lease from `leaseRemainingMs` with this computer's steady
 *     clock (performance.now, which does not jump when the date or time zone
 *     changes), never by comparing `leaseUntil` with the computer's date. Send a
 *     heartbeat every `heartbeatEveryMs`; each 200 resets the lease time. A 409
 *     or 404 means the job is no longer this worker's: stop the model call, send
 *     nothing, go to 1.
 *  4. Send the job's request to the local model, with no tools (model.js).
 *  5. Make a resultId once and `POST /result`. On a network failure, a 5xx, a
 *     429 or a 401, send the same resultId again, waiting a little longer each
 *     time, while the lease has time left by the steady clock, and then once
 *     more (a lease that ran out but was not put back yet is still accepted).
 *     On 200, 409 or 422 the job is settled. On 400 (the site could not read the
 *     result, so the job is still this worker's) it is released as
 *     unsupported-contract, so the next claim does not hand it back to be run
 *     again. Then stop the heartbeat, go to 1. A heartbeat and a try of the
 *     result are never on their way at the same time: each waits for the other
 *     to be answered (job.js says why).
 *  6. On shutdown, release a job in hand (`reason: shutting-down`), so it goes
 *     back to the queue at once without using up one of its tries.
 *
 * Answers the site may give to any call: 401 (the token was refused: it is read
 * again from the credential store before the next call, so a token stored with
 * `store-token` is picked up without a restart), 429 (wait Retry-After), and 5xx
 * or no answer (wait, longer each time, up to 2 minutes).
 *
 * The worker decides nothing about a job's content or where its answer goes: it
 * passes on the request the site built and sends back the text the model wrote.
 */
import { performance } from 'node:perf_hooks';
import { CAPABILITIES, CONTRACT_VERSIONS, MAX_CLAIMED_MS, POLL_IDLE_MAX_MS, POLL_IDLE_MS } from './constants.js';
import { work } from './job.js';
import { errorWait, readClaim, reportedName, sleep, waitAfterClaim } from './pacing.js';

export { RELEASE_TIMEOUT_MS } from './job.js';
export { errorWait, idleWait, readClaim, reportedName, sleep } from './pacing.js';

/** First and longest wait between tries of a result. */
export const RESULT_RETRY_FIRST_MS = 5_000;
export const RESULT_RETRY_MAX_MS = 60_000;

const DEFAULT_TIMING = {
  pollIdleMs: POLL_IDLE_MS,
  pollIdleMaxMs: POLL_IDLE_MAX_MS,
  modelTimeoutMs: 20 * 60_000,
  resultRetryFirstMs: RESULT_RETRY_FIRST_MS,
  resultRetryMaxMs: RESULT_RETRY_MAX_MS,
};

/** The waits in use: the defaults, with each option that is set put over them. */
function makeTiming(options) {
  const set = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined && value !== null));
  const timing = { ...DEFAULT_TIMING, ...set };
  timing.modelTimeoutMs = Math.min(timing.modelTimeoutMs, MAX_CLAIMED_MS);
  return timing;
}

/** Is the local model server up? A job taken while it is not would only fail. */
const modelReady = (ctx) =>
  ctx.model
    .listModels()
    .then(() => true)
    .catch(() => false);

/** One turn of the loop: returns how long to wait before the next one. */
async function turn(ctx, signal) {
  if (!(await modelReady(ctx))) {
    ctx.state.errorStreak += 1;
    const waitMs = errorWait(ctx.state.errorStreak, ctx.timing);
    ctx.log.warn('wait', { code: 'model-not-ready', attempt: ctx.state.errorStreak, waitMs });
    return waitMs;
  }
  const sentAt = ctx.now();
  const answer = await ctx.site.claim(ctx.report);
  ctx.log.info('claim', { status: answer.status, code: answer.code });
  if (answer.status !== 200) return waitAfterClaim(answer, ctx);
  ctx.state.errorStreak = 0;
  const claimed = readClaim(answer.body);
  if (!claimed) {
    ctx.log.error('claim-failed', { status: 200, code: 'unreadable-answer', waitMs: ctx.timing.pollIdleMs });
    return ctx.timing.pollIdleMs;
  }
  ctx.state.idleCount = 0;
  await work(ctx, claimed, sentAt, signal);
  return 0;
}

/** Run until the signal is aborted; a job in hand is released on the way out (job.js). */
async function run(ctx, signal) {
  ctx.log.info('worker-started', { version: ctx.report.workerVersion, model: ctx.report.model });
  while (!signal.aborted) {
    const waitMs = await turn(ctx, signal);
    if (waitMs > 0) await sleep(waitMs, signal);
  }
  ctx.log.info('worker-stopped', {});
}

/**
 * @param {object} deps
 * @param {ReturnType<import('./site.js').createSiteClient>} deps.site
 * @param {ReturnType<import('./model.js').createModelClient>} deps.model
 * @param {ReturnType<import('./log.js').createLogger>} deps.log
 * @param {{ model: string, workerVersion: string }} deps.reported
 * @param {() => void} [deps.forgetToken] read the token again before the next call
 * @param {{ pollIdleMs?: number, pollIdleMaxMs?: number, modelTimeoutMs?: number, resultRetryFirstMs?: number, resultRetryMaxMs?: number }} [deps.options]
 * @param {() => number} [deps.now] the steady clock, in milliseconds
 */
export function createWorker({ site, model, log, reported, forgetToken = () => {}, options = {}, now = () => performance.now() }) {
  const report = {
    workerVersion: reportedName(reported.workerVersion),
    model: reportedName(reported.model),
    capabilities: [...CAPABILITIES],
    contractVersions: [...CONTRACT_VERSIONS],
  };
  const ctx = { site, model, log, report, forgetToken, now, timing: makeTiming(options), state: { idleCount: 0, errorStreak: 0 } };
  return {
    report,
    /** Run until the signal is aborted; then release any job in hand and return. */
    run: (signal) => run(ctx, signal),
    /** For tests: one turn. */
    turn: (signal) => turn(ctx, signal),
  };
}
