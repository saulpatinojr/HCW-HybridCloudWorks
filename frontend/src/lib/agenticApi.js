/**
 * agenticApi.js — the browser's calls to the Agentic AI admin routes (ADR
 * 0052; the job contract, section 7). Agentic AI is the model on the owner's
 * own computer: the site queues a job, and a small program on that computer
 * (the worker) fetches it, runs it and sends the answer back later.
 *
 *   GET    cms/agentic/status                     editor       what the card shows
 *   PUT    cms/agentic/engine                     super_admin  Cloud AI or Agentic AI per task
 *   GET    cms/agentic/jobs                       editor       the jobs, no prompts
 *   POST   cms/agentic/jobs                       editor       queue a job
 *   POST   cms/agentic/jobs/{id}/requeue          editor       Queue again
 *   POST   cms/agentic/jobs/{id}/cancel           editor       cancel a queued job
 *   POST   cms/agentic/workers/{workerId}/token   super_admin  make or replace a token
 *   DELETE cms/agentic/workers/{workerId}/token   super_admin  revoke it
 *
 * A worker token comes back in one answer only, the one that made it. This
 * module hands it to the caller and keeps no copy; nothing here writes it to
 * storage or a log.
 */
import { getJSON, postJSON, sendJSON } from '@/lib/api';

export const AGENTIC_STATUS_ROUTE = 'cms/agentic/status';
export const AGENTIC_JOBS_ROUTE = 'cms/agentic/jobs';

const enc = encodeURIComponent;

/**
 * True when a call failed because the server is older than this website:
 * the route itself is missing (404 from the host, with no `not-found` code
 * of ours). A 404 that the route answered (`not-found`, a job that is gone)
 * is a real answer, not an old server.
 */
export function isServerTooOld(error) {
  return error?.status === 404 && !/^not-found\b/.test(String(error?.message ?? ''));
}

/** The sentence a screen shows when the server has no Agentic AI routes yet. */
export const SERVER_TOO_OLD =
  'The server has not been updated for Agentic AI yet, so this cannot be shown or changed. It works once the server deploy that carries Agentic AI has run.';

/**
 * The refusals the Agentic AI routes answer with, as plain sentences. The
 * server answers `{ error: <code>, message }`, and the shared API client
 * puts the code first ("job-claimed — A job ..."), which reads like a
 * fault. A code not listed here shows the server's own sentence instead.
 */
const REFUSAL_SENTENCES = Object.freeze({
  'not-found': 'That job or worker is no longer there. Read the card again.',
  'job-claimed': 'Your computer has already started this job, so it can no longer be cancelled.',
  'already-finished': 'The job has already finished, so there is nothing to cancel.',
  'job-not-finished': 'Only a finished job can be queued again.',
  'job-changed': 'The job changed while this was being done. Read the card again and retry.',
  'already-queued': 'This page already has a caption job waiting.',
  'task-not-queueable': 'This task cannot run on Agentic AI.',
  'invalid-engine': 'That engine is not one this site knows.',
  'invalid-worker':
    'A worker name is lower-case letters, digits and dashes, up to 40, and does not start with "token-".',
  'agent-key-refused': 'An agent key cannot use Agentic AI.',
  'agentic-engine-unknown':
    'The AI engine setting could not be read just now, so nothing was changed. Try again in a minute.',
  failed: 'The server could not do it just now. Try again in a minute.',
});

/**
 * One failed Agentic AI call as one plain sentence: the server-too-old
 * sentence, a known refusal in plain words, the server's own sentence for
 * any other code, or the error as it came. The log reference, when there is
 * one, is kept at the end so the owner can still find the server's line.
 */
export function refusalSentence(error) {
  if (isServerTooOld(error)) return SERVER_TOO_OLD;
  const text = String(error?.message ?? '').trim();
  if (!text) return 'The request failed.';
  const reference = / \(reference [^)]+\)$/.exec(text)?.[0] ?? '';
  const body = reference ? text.slice(0, -reference.length) : text;
  const match = /^([a-z][a-z0-9-]*)(?: — ([\s\S]+))?$/.exec(body);
  if (!match) return text;
  const [, code, serverSentence] = match;
  const sentence = REFUSAL_SENTENCES[code] ?? serverSentence ?? text;
  return `${sentence}${reference}`;
}

/** True when the server refused because the job for this content is already queued. */
export const isAlreadyQueued = (error) =>
  error?.status === 409 && /^already-queued\b/.test(String(error?.message ?? ''));

export const readAgenticStatus = () => getJSON(AGENTIC_STATUS_ROUTE);

export async function listAgenticJobs() {
  const answer = await getJSON(AGENTIC_JOBS_ROUTE);
  return Array.isArray(answer?.jobs) ? answer.jobs : [];
}

/** Resolves to the engines the server read back after the save. */
export async function setAgenticEngine(task, engine) {
  const answer = await sendJSON('cms/agentic/engine', 'PUT', { task, engine });
  return answer?.engines ?? null;
}

/**
 * Queue a job. The server builds the prompt from the stored, live content
 * record, so only the content id and where the draft goes are sent.
 */
export async function enqueueAgenticJob({
  task = 'socialCaption',
  contentId,
  platforms,
  accountIds,
}) {
  const answer = await postJSON(AGENTIC_JOBS_ROUTE, { task, contentId, platforms, accountIds });
  return answer?.job ?? null;
}

export async function requeueAgenticJob(id) {
  return (await postJSON(`${AGENTIC_JOBS_ROUTE}/${enc(id)}/requeue`, {}))?.job ?? null;
}

export async function cancelAgenticJob(id) {
  return (await postJSON(`${AGENTIC_JOBS_ROUTE}/${enc(id)}/cancel`, {}))?.job ?? null;
}

/**
 * Make or replace a worker's token. Resolves to the server's answer, whose
 * `token` is the only copy there will ever be; `oldTokenStopped: false`
 * means an older token could not be removed yet and still works.
 */
export const makeWorkerToken = (workerId) =>
  postJSON(`cms/agentic/workers/${enc(workerId)}/token`, {});

export const revokeWorkerToken = (workerId) =>
  sendJSON(`cms/agentic/workers/${enc(workerId)}/token`, 'DELETE');
