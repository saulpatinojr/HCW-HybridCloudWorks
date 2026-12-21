/**
 * agentic/worker-result.js — `POST /api/agentic/v1/jobs/{id}/result` (ADR
 * 0052, section 4; the job contract, section 4.3): the answer, or why there
 * is none.
 *
 * ORDER OF WRITES. The job is finished first, with a conditional write on the
 * ETag it was read with, so a worker whose lease lapsed while it worked (the
 * job was put back, or another worker took it) gets 409 lease-lost and
 * nothing else is written. The draft's id is worked out from the job and its
 * run, so it is recorded in the finished job before the draft exists. Only
 * then is the draft written and the content document stamped. Both steps are
 * safe to repeat, and a retry with the same resultId (a replay) repeats them,
 * so a crash between the job write and the draft write still ends with
 * exactly one draft.
 *
 * Where the answer goes is the job's own frozen `target`; anything the
 * worker's body says about a target or a record is ignored.
 */
import { featureSource, recordAiUsage } from '../ai/usage.js';
import { MAX_RESULT_BYTES, WORKER_ERROR_CODES, cleanOutput, draftIdFor, finishJob, isFinished, isReportedName } from './jobs.js';
import { DRAFT_WRITERS, QUEUE_TASKS, contentStampsOnFailure, contentStampsOnSuccess } from './task-kinds.js';
import { note, replaceJob, stampContent } from './service.js';
import { hasLeaseId, holdsLease, invalidRequest, jobRoute, json, leaseLost, nowMsOf } from './worker-common.js';

const RESULT_ID = /^[A-Za-z0-9-]{8,64}$/;
const RESULT_STATUSES = ['succeeded', 'failed'];

/** A result body: a lease, a resultId of the site's shape, and a status the contract knows. */
const isResultBody = (body) =>
  hasLeaseId(body) && typeof body.resultId === 'string' && RESULT_ID.test(body.resultId) && RESULT_STATUSES.includes(body.status);

/** The answer a stored result gives again, for a retry with the same resultId. */
function replayOf(result) {
  if (result.statusCode === 422) return json(422, { error: 'invalid-output' });
  if (result.status === 'succeeded') return json(200, { status: 'succeeded', draft: result.draft });
  return json(200, { status: 'failed' });
}

/** Token counts a worker reports, kept only as small whole numbers. */
function cleanUsage(usage) {
  const count = (value) => (Number.isInteger(value) && value >= 0 && value <= 10_000_000 ? value : 0);
  const u = usage && typeof usage === 'object' ? usage : {};
  return { inputTokens: count(u.inputTokens), outputTokens: count(u.outputTokens), durationMs: count(u.durationMs) };
}

/** True when the text fits the task's answer format (any text, or valid JSON for a json task). */
function fitsFormat(text, format) {
  if (format !== 'json') return true;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The cleaned answer, or null when nothing usable is left. */
function usableText(job, output) {
  const kind = QUEUE_TASKS[job.task];
  if (!kind || typeof output !== 'string' || Buffer.byteLength(output, 'utf8') > MAX_RESULT_BYTES) return null;
  const text = cleanOutput(output, kind.maxChars);
  return text && fitsFormat(text, kind.responseFormat) ? text : null;
}

/** A worker's own `failed`: `{ bad }` for a code the contract does not list. */
function judgeFailure(body) {
  const code = body.error?.code;
  if (!WORKER_ERROR_CODES.includes(code)) return { bad: true };
  return { statusCode: 200, status: 'failed', errorCode: code, model: isReportedName(body.model) ? body.model : null };
}

/** A worker's `succeeded`: the cleaned text, or a 422 invalid-output. */
function judgeOutput(job, body) {
  const model = isReportedName(body.model) ? body.model : null;
  const text = model ? usableText(job, body.output) : null;
  if (!text) return { statusCode: 422, status: 'failed', errorCode: 'invalid-output', model };
  return { statusCode: 200, status: 'succeeded', errorCode: null, model, text };
}

/**
 * What a result body means, before anything is written: `{ bad }` for a
 * request to refuse with 400 and no change, or the outcome to store.
 */
const judgeResult = (job, body) => (body.status === 'failed' ? judgeFailure(body) : judgeOutput(job, body));

/** The draft a successful result will write, known before it is written: its kind and fixed id. */
function draftRefFor(job) {
  if (!DRAFT_WRITERS[job.target?.kind]) throw new Error('no draft writer for this target');
  return { kind: job.target.kind, id: draftIdFor(job) };
}

/** Finish the job under its ETag (throws the 412 for the caller). Nothing else is written yet. */
function finishFirst(deps, job, body, judged, workerId) {
  const result = {
    resultId: body.resultId,
    statusCode: judged.statusCode,
    status: judged.status,
    model: judged.model,
    usage: cleanUsage(body.usage),
    error: judged.errorCode ? { code: judged.errorCode } : null,
    draft: judged.status === 'succeeded' ? draftRefFor(job) : null,
    workerId,
  };
  return replaceJob(deps.store, finishJob(job, judged.status, result, nowMsOf(deps)));
}

/**
 * What a finished job's outcome writes, after the job itself: the draft and
 * the success stamp, or the failure stamp. Safe to repeat: the draft's id is
 * fixed, and the stamps carry the job's own finish time, so a replay writes
 * the same values again.
 */
async function writeOutcome(deps, job, judged) {
  const finishedMs = Date.parse(job.finishedAt || '') || nowMsOf(deps);
  if (judged.status !== 'succeeded') {
    await stampContent(deps, job.target?.contentId, contentStampsOnFailure(job.task, judged.errorCode));
    return;
  }
  const write = DRAFT_WRITERS[job.target.kind];
  const draft = await write({ store: deps.store, job, text: judged.text, model: judged.model, workerId: job.result.workerId, nowMs: finishedMs });
  await stampContent(deps, job.target.contentId, contentStampsOnSuccess(job.task, draft, finishedMs));
}

/** The usage row a successful result adds to the AI usage report, once, on the first answer. */
function recordUsage(deps, job) {
  return recordAiUsage(
    { store: deps.store, ai: null, now: deps.now },
    {
      provider: 'agentic',
      model: job.result.model,
      promptTokens: job.result.usage.inputTokens,
      completionTokens: job.result.usage.outputTokens,
      source: featureSource(job.task),
      costUsd: 0,
    }
  );
}

/**
 * A result for a job that has finished: the same resultId from the same
 * worker is answered as the first time, after writing again whatever a
 * failure may have left out (the draft, the stamp); anything else is 409.
 */
async function finishedAnswer(deps, job, body, workerId) {
  if (job.result?.resultId !== body.resultId || job.result?.workerId !== workerId) {
    note(deps.log, 'result', 'already-finished');
    return json(409, { error: 'already-finished' });
  }
  const judged = judgeResult(job, body);
  if (!judged.bad && judged.status === job.result.status) await writeOutcome(deps, job, judged);
  return replayOf(job.result);
}

/** Decide one result for one read of the job. */
async function settle(deps, job, body, workerId) {
  if (isFinished(job)) return finishedAnswer(deps, job, body, workerId);
  // A lease that has passed but was not put back yet still counts: the job
  // is still claimed under this leaseId, so finished work is kept.
  if (!holdsLease(job, body.leaseId) || job.claim?.workerId !== workerId) return leaseLost(deps.log, 'result');
  const judged = judgeResult(job, body);
  if (judged.bad) return invalidRequest();
  const written = await finishFirst(deps, job, body, judged, workerId);
  await writeOutcome(deps, written, judged);
  if (judged.status === 'succeeded') await recordUsage(deps, written);
  if (judged.statusCode === 422) note(deps.log, 'result', 'invalid-output');
  return replayOf(written.result);
}

/** POST /api/agentic/v1/jobs/{id}/result */
export const result = (deps, request, context) =>
  jobRoute(deps, request, context, {
    route: 'result',
    failedLine: 'agentic result: failed',
    isValid: isResultBody,
    decide: (job, body, workerId) => settle(deps, job, body, workerId),
  });
