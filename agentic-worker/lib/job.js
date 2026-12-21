/**
 * Working one claimed job to its end (the job contract, section 6, steps 3 to 6).
 *
 * Every function takes `ctx`, the worker's parts: `site`, `model`, `log`,
 * `report` (what the worker tells the site about itself), `timing`, `now` (the
 * steady clock) and `forgetToken`. A job in hand is `held`: the claim, plus
 * `leaseEndsAt` on the steady clock and `lost` once the site has taken it back.
 */
import { randomUUID } from 'node:crypto';
import { CONTRACT_VERSIONS, MAX_CLAIMED_MS } from './constants.js';
import { safeTask, sleep } from './pacing.js';

/** How long a release on shutdown may take before the worker stops anyway. */
export const RELEASE_TIMEOUT_MS = 10_000;

const errorCode = (answer) => answer.code ?? answer.body?.error;

/** Hand a job back; never throws, never waits long. */
export async function release(ctx, held, reason) {
  const giveUp = new AbortController();
  const answer = await Promise.race([
    ctx.site.release(held.job.id, held.leaseId, reason),
    sleep(RELEASE_TIMEOUT_MS, giveUp.signal).then(() => ({ status: 0, code: 'timeout' })),
  ]).finally(() => giveUp.abort());
  const fields = { jobId: held.job.id, reason, status: answer.status };
  if (answer.status === 200) ctx.log.info('released', fields);
  else ctx.log.warn('release-failed', { ...fields, code: errorCode(answer) });
}

/** Read one heartbeat answer. Returns true when the lease is lost (409 or 404). */
function readHeartbeat(ctx, held, answer, sentAt) {
  const remaining = Number(answer.body?.leaseRemainingMs);
  if (answer.status === 200 && Number.isFinite(remaining)) {
    // The lease is timed from when the heartbeat was sent, by the steady clock.
    held.leaseEndsAt = sentAt + Math.max(0, remaining);
    ctx.log.info('heartbeat', { jobId: held.job.id, status: 200, leaseMs: remaining });
    return false;
  }
  if (answer.status === 409 || answer.status === 404) {
    ctx.log.warn('lease-lost', { jobId: held.job.id, status: answer.status, code: answer.body?.error });
    held.lost = true;
    return true;
  }
  if (answer.status === 401) ctx.forgetToken();
  ctx.log.warn('heartbeat-failed', { jobId: held.job.id, status: answer.status, code: errorCode(answer) });
  return false;
}

/**
 * Heartbeats every `heartbeatEveryMs` until `stop` is aborted or the lease is
 * lost, when `onLost` is called. A failed heartbeat is logged and the next one
 * tries again.
 */
export async function heartbeats(ctx, held, stop, onLost) {
  while (!stop.aborted) {
    await sleep(held.heartbeatEveryMs, stop);
    if (stop.aborted) break;
    const sentAt = ctx.now();
    const answer = await ctx.site.heartbeat(held.job.id, held.leaseId);
    // A heartbeat already on its way when the result settled the job gets a 409
    // that means nothing; once told to stop, its answer is not read.
    if (stop.aborted) break;
    if (readHeartbeat(ctx, held, answer, sentAt)) {
      onLost();
      break;
    }
  }
}

/** The result body for a model outcome. */
export function resultBody(ctx, held, outcome, resultId) {
  const base = { leaseId: held.leaseId, resultId, model: ctx.report.model };
  if (outcome.ok) return { ...base, status: 'succeeded', output: outcome.output, usage: outcome.usage };
  return { ...base, status: 'failed', error: { code: outcome.code } };
}

/**
 * The result answers that end the worker's part in a job, with how each is logged
 * and what `sendResult` then returns: 'settled' when the site took the result or
 * the job is no longer this worker's, 'refused' for a 400.
 *
 * A 400 means the site could not read the result at all, so it changed nothing and
 * the job is still claimed by this worker. Left like that, the next claim would hand
 * the same job back and the model would run it again. So the job is handed back
 * instead (`work` releases it as unsupported-contract: the worker and the site
 * disagree about the contract), which puts it back in the queue; the site's cap on
 * releases makes repeated refusals count as tries, so the job cannot loop forever.
 */
const ENDED = {
  200: { level: 'info', event: 'result-sent', code: (body) => body?.status ?? body?.error, outcome: 'settled' },
  422: { level: 'info', event: 'result-sent', code: (body) => body?.status ?? body?.error, outcome: 'settled' },
  409: { level: 'warn', event: 'lease-lost', code: (body) => body?.error, outcome: 'settled' },
  404: { level: 'warn', event: 'lease-lost', code: (body) => body?.error, outcome: 'settled' },
  400: { level: 'error', event: 'result-given-up', code: (body) => body?.error, outcome: 'refused' },
};

/** Wait before the next try of a result, or mark the next try as the last when the lease has run out. */
async function pauseBeforeRetry(ctx, held, tries, { answer, fields, signal }) {
  const left = held.leaseEndsAt - ctx.now();
  if (left <= 0) {
    // A lease that ran out but was not put back yet is still accepted: one more try.
    tries.last = true;
    ctx.log.warn('result-retry', { ...fields, code: answer.code ?? 'lease-ended', waitMs: 0 });
    return;
  }
  const pause = Math.min(answer.retryAfterMs ?? tries.waitMs, left);
  ctx.log.warn('result-retry', { ...fields, code: errorCode(answer), waitMs: pause });
  await sleep(pause, signal);
  tries.waitMs = Math.min(tries.waitMs * 2, ctx.timing.resultRetryMaxMs);
}

/**
 * Send the result, with the same resultId on every try, while the lease has time
 * left and then once more. Returns 'settled' (200, 409, 404 or 422), 'refused' (a
 * 400 no retry would change; the caller hands the job back), or false when it gave
 * up or was stopped.
 */
export async function sendResult(ctx, held, body, signal) {
  const tries = { attempt: 0, last: false, waitMs: ctx.timing.resultRetryFirstMs };
  for (;;) {
    tries.attempt += 1;
    const answer = await ctx.site.result(held.job.id, body);
    const fields = { jobId: held.job.id, status: answer.status, attempt: tries.attempt };
    const ended = ENDED[answer.status];
    if (ended) {
      ctx.log[ended.level](ended.event, { ...fields, code: ended.code(answer.body) });
      return ended.outcome;
    }
    if (answer.status === 401) ctx.forgetToken();
    if (tries.last || held.lost || signal.aborted) {
      ctx.log.error('result-given-up', { ...fields, code: errorCode(answer) });
      return false;
    }
    await pauseBeforeRetry(ctx, held, tries, { answer, fields, signal });
  }
}

function logOutcome(ctx, job, outcome, ms) {
  if (outcome.ok) {
    const { inputTokens, outputTokens } = outcome.usage;
    ctx.log.info('model-call', { jobId: job.id, ms, outputBytes: Buffer.byteLength(outcome.output, 'utf8'), inputTokens, outputTokens });
  } else {
    ctx.log.warn('model-failed', { jobId: job.id, code: outcome.code, ms });
  }
}

/** Run the model on a held job and send what it wrote. Returns what sendResult returns, or false. */
async function runHeld(ctx, held, claimSentAt, { signal, stopModel }) {
  const started = ctx.now();
  // The model may take what is left of the 30 minutes a job may stay claimed, at most.
  const timeoutMs = Math.max(1, Math.min(ctx.timing.modelTimeoutMs, MAX_CLAIMED_MS - (started - claimSentAt)));
  const outcome = await ctx.model.complete(held.job.request, { signal: stopModel.signal, timeoutMs });
  if (outcome.aborted || held.lost) return false;
  logOutcome(ctx, held.job, outcome, ctx.now() - started);
  return sendResult(ctx, held, resultBody(ctx, held, outcome, randomUUID()), signal);
}

/** Work one claimed job to its end. */
export async function work(ctx, claimed, claimSentAt, signal) {
  const held = { ...claimed, leaseEndsAt: claimSentAt + claimed.leaseRemainingMs, lost: false };
  const { job } = held;
  ctx.log.info('job-claimed', { jobId: job.id, task: safeTask(job.task), contractVersion: job.contractVersion, leaseMs: held.leaseRemainingMs });
  if (!CONTRACT_VERSIONS.includes(job.contractVersion)) {
    ctx.log.warn('job-unsupported', { jobId: job.id, contractVersion: job.contractVersion });
    await release(ctx, held, 'unsupported-contract');
    return;
  }

  const stopHeartbeat = new AbortController();
  const stopModel = new AbortController();
  const onShutdown = () => stopModel.abort();
  signal.addEventListener('abort', onShutdown, { once: true });
  const beating = heartbeats(ctx, held, stopHeartbeat.signal, () => stopModel.abort());
  let ended = false;
  try {
    ended = await runHeld(ctx, held, claimSentAt, { signal, stopModel });
  } finally {
    stopHeartbeat.abort();
    await beating;
    signal.removeEventListener('abort', onShutdown);
    if (ended === 'refused' && !held.lost) await release(ctx, held, 'unsupported-contract');
    else if (signal.aborted && !ended && !held.lost) await release(ctx, held, 'shutting-down');
  }
}
