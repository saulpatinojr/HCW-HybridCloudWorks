/**
 * The worker's small helpers: sleeping, the waits between claims, and reading
 * what the site answered. None of them talks to the site or the model.
 */
import {
  HEARTBEAT_EVERY_MS,
  IDLE_ANSWERS_BEFORE_SLOWING,
  JOB_ID_PATTERN,
  LEASE_ID_PATTERN,
  MAX_CLAIMED_MS,
  REPORTED_NAME_PATTERN,
} from './constants.js';

/** A sleep that ends early, without an error, when the signal is aborted. */
export function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * A model name in the shape the site accepts (REPORTED_NAME_PATTERN): characters
 * outside it become '-', and it is cut to 100. The model server still gets the
 * real name; this is only what the card shows.
 */
export function reportedName(name) {
  const cleaned = String(name || '')
    .replace(/[^A-Za-z0-9._:/-]/g, '-')
    .slice(0, 100);
  return REPORTED_NAME_PATTERN.test(cleaned) ? cleaned : 'unknown';
}

/** The wait after an empty claim: the idle wait, or the longer one after ten in a row. */
export const idleWait = (idleCount, { pollIdleMs, pollIdleMaxMs }) =>
  idleCount >= IDLE_ANSWERS_BEFORE_SLOWING ? pollIdleMaxMs : pollIdleMs;

/** The wait after the n-th failure in a row (a 5xx, no answer): doubling from the idle wait, up to the longest. */
export const errorWait = (streak, { pollIdleMs, pollIdleMaxMs }) =>
  Math.min(pollIdleMs * 2 ** Math.max(0, Math.min(streak - 1, 10)), pollIdleMaxMs);

const isJob = (job) => typeof job?.id === 'string' && JOB_ID_PATTERN.test(job.id);
const isLease = (lease) => typeof lease?.leaseId === 'string' && LEASE_ID_PATTERN.test(lease.leaseId);
const heartbeatEvery = (value) => {
  const every = Number(value);
  return Number.isFinite(every) && every > 0 ? Math.min(every, HEARTBEAT_EVERY_MS) : HEARTBEAT_EVERY_MS;
};

/** What a 200 claim answer holds, checked; null when it is not usable. */
export function readClaim(body) {
  const remaining = Number(body?.lease?.leaseRemainingMs);
  const usable = isJob(body?.job) && isLease(body?.lease) && Number.isFinite(remaining) && remaining >= 0;
  if (!usable) return null;
  return {
    job: body.job,
    leaseId: body.lease.leaseId,
    leaseRemainingMs: Math.min(remaining, MAX_CLAIMED_MS),
    heartbeatEveryMs: heartbeatEvery(body.heartbeatEveryMs),
  };
}

/** A job's task name for the log, only when it is plain letters and digits. */
export const safeTask = (task) => (typeof task === 'string' && /^[A-Za-z0-9]{1,40}$/.test(task) ? task : undefined);

/*
 * What to do after a claim answer that brought no job. Each rule says how long to
 * wait; `ctx.state` holds the counts of empty answers and failures in a row.
 */
function afterIdle(answer, { state, timing, log }) {
  state.errorStreak = 0;
  state.idleCount += 1;
  const waitMs = idleWait(state.idleCount, timing);
  log.info('idle', { status: 204, idleCount: state.idleCount, waitMs });
  return waitMs;
}

function afterTokenProblem(answer, { timing, log, forgetToken }) {
  if (answer.status === 401) log.warn('token-refused', { status: 401 });
  else log.warn('token-missing', {});
  // Read the token again before the next call, so a token stored with
  // store-token is picked up without a restart.
  forgetToken();
  return timing.pollIdleMaxMs;
}

function afterRateLimit(answer, { timing, log }) {
  const waitMs = answer.retryAfterMs ?? timing.pollIdleMs;
  log.warn('rate-limited', { status: 429, waitMs });
  return waitMs;
}

function afterRefusal(answer, { timing, log }) {
  // The site refused what the worker reports (its model or version name).
  // Trying again at once would be refused again.
  log.error('claim-failed', { status: 400, code: answer.body?.error, waitMs: timing.pollIdleMaxMs });
  return timing.pollIdleMaxMs;
}

function afterFailure(answer, { state, timing, log }) {
  state.errorStreak += 1;
  const waitMs = errorWait(state.errorStreak, timing);
  log.warn('claim-failed', { status: answer.status, code: answer.code, attempt: state.errorStreak, waitMs });
  return waitMs;
}

const CLAIM_ANSWERS = [
  { when: (answer) => answer.status === 204, then: afterIdle },
  { when: (answer) => answer.status === 401 || answer.code === 'no-token', then: afterTokenProblem },
  { when: (answer) => answer.status === 429, then: afterRateLimit },
  { when: (answer) => answer.status === 400, then: afterRefusal },
];

/** How long to wait after a claim answer that brought no job (anything else is a failure, waited out longer each time). */
export function waitAfterClaim(answer, ctx) {
  const rule = CLAIM_ANSWERS.find(({ when }) => when(answer));
  return (rule ? rule.then : afterFailure)(answer, ctx);
}
