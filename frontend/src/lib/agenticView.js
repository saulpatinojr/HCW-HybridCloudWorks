/**
 * agenticView.js — how the Agentic AI screens read the server's answers (ADR
 * 0052, section 10). Pure functions only, so the card, the Health page and
 * the Social Hub say the same thing about the same answer.
 *
 * THE LIGHT. A worker computer that is off is the normal state, so it is
 * grey ("asleep"), never red. It is green while a worker has asked for work
 * in the last few minutes, and amber once the oldest queued job has waited
 * more than a day. Nothing here is ever "broken": the site cannot reach the
 * worker's computer, it can only notice that it has not been asked.
 */

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * A worker that asked for work this recently counts as awake. It asks every
 * 30 seconds, or every 2 minutes after a quiet spell, and the server notes
 * it at most once a minute, so five minutes leaves room for both.
 */
export const AWAKE_WITHIN_MS = 5 * MINUTE_MS;
/** A queued job older than this turns the light amber. */
export const WAITING_TOO_LONG_MS = DAY_MS;

/** The label every result made by the local model carries (the server's ENGINE_LABELS). */
export const AGENTIC_LABEL = 'Agentic AI (local)';

/** The engines a queueable task may have, as the picker names them. */
export const ENGINE_CHOICES = Object.freeze([
  { id: 'cloud', label: 'Cloud AI' },
  { id: 'agentic', label: 'Agentic AI' },
]);

const timeOf = (iso) => {
  const ms = Date.parse(iso ?? '');
  return Number.isFinite(ms) ? ms : null;
};

/** The newest `lastSeenAt` of any worker, or null. */
export function lastSeenOf(workers) {
  const times = (Array.isArray(workers) ? workers : [])
    .map((w) => timeOf(w?.lastSeenAt))
    .filter((t) => t !== null);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/** The worker seen most recently, or null. */
export function newestWorker(workers) {
  const list = (Array.isArray(workers) ? workers : []).filter(
    (w) => timeOf(w?.lastSeenAt) !== null
  );
  return list.sort((a, b) => timeOf(b.lastSeenAt) - timeOf(a.lastSeenAt))[0] ?? null;
}

const LIGHTS = Object.freeze({
  asleep: { id: 'asleep', label: 'Asleep', tone: 'muted', systemStatus: 'healthy' },
  awake: { id: 'awake', label: 'Awake', tone: 'ok', systemStatus: 'healthy' },
  waiting: { id: 'waiting', label: 'Waiting too long', tone: 'warn', systemStatus: 'degraded' },
});

/**
 * The card's light for a status answer: `{ id, label, tone, systemStatus,
 * sentence }`. `systemStatus` is the Health page's word for it (lib/status.js):
 * asleep and awake are both healthy, because an off computer is normal.
 */
export function agenticLight(status, nowMs = Date.now()) {
  const oldest = timeOf(status?.queue?.oldestQueuedAt);
  const depth = Number(status?.queue?.depth) || 0;
  const seen = timeOf(lastSeenOf(status?.workers));
  if (depth > 0 && oldest !== null && nowMs - oldest > WAITING_TOO_LONG_MS) {
    return {
      ...LIGHTS.waiting,
      sentence: `${depth} job${depth === 1 ? '' : 's'} queued, the oldest for more than a day. Turn on the worker computer, or cancel what is no longer needed.`,
    };
  }
  if (seen !== null && nowMs - seen <= AWAKE_WITHIN_MS) {
    return {
      ...LIGHTS.awake,
      sentence: 'The worker computer asked for work in the last few minutes.',
    };
  }
  return {
    ...LIGHTS.asleep,
    sentence:
      depth > 0
        ? `${depth} job${depth === 1 ? '' : 's'} queued; they wait until the worker computer is on.`
        : 'The worker computer is not asking for work right now. That is normal when it is off.',
  };
}

/** What each job state means, in the words the screens show. */
const JOB_STATES = Object.freeze({
  queued: { label: 'Queued', tone: 'warn', sentence: 'Queued, waits for your computer.' },
  claimed: { label: 'Working', tone: 'warn', sentence: 'Your computer is writing it now.' },
  succeeded: { label: 'Draft ready', tone: 'ok', sentence: 'Done: the draft is ready to read.' },
  failed: { label: 'Failed', tone: 'bad', sentence: 'The job ended without a draft.' },
  cancelled: { label: 'Cancelled', tone: 'muted', sentence: 'Cancelled before it ran.' },
  expired: {
    label: 'Expired',
    tone: 'muted',
    sentence: 'Waited too long and was closed. Queue it again if it is still wanted.',
  },
});

/** `{ id, label, tone, sentence }` for a job, with the failure code when there is one. */
export function jobState(job) {
  const known = JOB_STATES[job?.status];
  if (!known)
    return {
      id: 'unknown',
      label: 'Unknown',
      tone: 'muted',
      sentence: 'The job is in a state this page does not know.',
    };
  const code = job?.result?.error?.code;
  const sentence = job.status === 'failed' && code ? `${known.sentence} (${code})` : known.sentence;
  return { id: job.status, ...known, sentence };
}

const FINISHED = new Set(['succeeded', 'failed', 'cancelled', 'expired']);

export const isFinishedJob = (job) => FINISHED.has(job?.status);
export const canCancelJob = (job) => job?.status === 'queued';
export const canRequeueJob = (job) => isFinishedJob(job);

/** The newest job for one task and piece of content, or null. */
export function jobForContent(jobs, contentId, task = 'socialCaption') {
  return (
    (Array.isArray(jobs) ? jobs : [])
      .filter((job) => job?.task === task && job?.contentId === contentId)
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null
  );
}

/** A task's engine as the server read it back, or null when it is not known. */
export function engineOf(status, task) {
  if (!status || status.engineReadable === false) return null;
  const engine = status.engines?.[task];
  return engine === 'agentic' || engine === 'cloud' ? engine : null;
}

/** A worker name the server accepts (tokens.js WORKER_ID_PATTERN, minus the reserved prefix). */
export const isWorkerName = (value) =>
  typeof value === 'string' &&
  /^[a-z0-9][a-z0-9-]{0,39}$/.test(value) &&
  !value.startsWith('token-');

/** One row per worker that holds a token: its name and the token's dates. */
export function tokenRows(tokens) {
  const byWorker = new Map();
  for (const row of Array.isArray(tokens) ? tokens : []) {
    if (!row?.workerId) continue;
    const held = byWorker.get(row.workerId);
    if (!held || String(row.createdAt ?? '') > String(held.createdAt ?? ''))
      byWorker.set(row.workerId, row);
  }
  return [...byWorker.values()].sort((a, b) => a.workerId.localeCompare(b.workerId));
}

/** The chip a caption carries: its `aiEngine.label`, or null when it has none. */
export function engineChipLabel(aiEngine) {
  const label = typeof aiEngine?.label === 'string' ? aiEngine.label.trim() : '';
  return label ? label.slice(0, 60) : null;
}

/**
 * A task's label from the status answer's `queueableTasks` ("Social
 * captions"), so a job row never shows the code name; the code name only
 * when the server gave no label for it.
 */
export function taskLabelOf(status, taskId) {
  const tasks = Array.isArray(status?.queueableTasks) ? status.queueableTasks : [];
  const label = tasks.find((task) => task?.id === taskId)?.label;
  return typeof label === 'string' && label.trim()
    ? label.trim()
    : String(taskId ?? 'Unknown task');
}

/** True once the draft the job wrote is among `drafts` (the draft carries its job's id). */
export const draftArrivedFor = (job, drafts) =>
  Boolean(job?.id) &&
  (Array.isArray(drafts) ? drafts : []).some((draft) => draft?.aiEngine?.jobId === job.id);

/**
 * How many more reads a finished job may wait for its draft. The worker's
 * answer writes the draft and then marks the job done, but the page reads
 * the jobs and the drafts side by side, so one read can see "done" without
 * the draft. A few more reads close that gap; the limit stops the polling
 * when the draft has since been dismissed or used.
 */
export const DRAFT_WAIT_READS = 4;

/**
 * Whether the page should read the job and drafts again: while the job
 * waits or runs, and for at most DRAFT_WAIT_READS reads after it succeeded
 * while its draft is not yet listed (`waits` is how many such reads ran).
 */
export function keepReadingJob(job, drafts, waits = 0) {
  if (!job) return false;
  if (!isFinishedJob(job)) return true;
  return job.status === 'succeeded' && !draftArrivedFor(job, drafts) && waits < DRAFT_WAIT_READS;
}
