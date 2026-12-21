/**
 * agentic/admin-common.js — what the Agentic AI admin routes share (ADR
 * 0052; the job contract, section 7): the answer shapes, the role guard with
 * its refusal of agent keys, the answer for a refusal this module raises,
 * and what the card may see of a job.
 */
import { isAgentUser } from '../agent-content/agent-keys.js';
import { isQueueableTask } from '../ai/tasks.js';
import { authoredMessage, errorFacts } from '../http/error-response.js';
import { AgenticEngineUnknownError, engineForTask } from './engine.js';
import { isJobId } from './jobs.js';
import { AgenticRefusal, note, readJob } from './service.js';

export const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

export const refuse = (status, code, message) => json(status, { error: code, ...(message ? { message } : {}) });

/** The request's JSON body when it is an object, or null. */
export async function bodyOf(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

export const actorId = (user) => user?.oid || user?.sub || user?.id || 'unknown';

/** The guard, and the refusal of an agent user on every route here. */
async function signedIn(deps, request, role) {
  const auth = await deps.guard.requireRole(request, role);
  if (auth.error) return auth;
  if (isAgentUser(auth.user)) return { error: refuse(403, 'agent-key-refused', 'Agent keys cannot use the Agentic AI routes.') };
  return auth;
}

/** The answer for a refusal this module raises, or null for any other error. */
function refusalAnswer(error) {
  if (error instanceof AgenticRefusal) return refuse(error.status, error.code, authoredMessage(error, 'Refused.'));
  if (error instanceof AgenticEngineUnknownError) {
    return refuse(503, 'agentic-engine-unknown', authoredMessage(error, 'The AI engine setting could not be read.'));
  }
  return null;
}

/**
 * One admin route: the role guard (and the refusal of an agent key), then
 * `run(auth)`. A refusal this module raises is answered with its code (and,
 * when `refusalStep` is given, logged as one fixed line); any other error is
 * logged as `failedLine` and answered 500 with `failedMessage`.
 */
export async function adminRoute(deps, request, context, { role, failedLine, failedMessage, refusalStep = null, run }) {
  const auth = await signedIn(deps, request, role);
  if (auth.error) return auth.error;
  try {
    return await run(auth);
  } catch (error) {
    const answer = refusalAnswer(error);
    if (answer) {
      if (refusalStep) note(deps.log, refusalStep, error.code || 'refused');
      return answer;
    }
    context.error?.(failedLine, errorFacts(error));
    return refuse(500, 'failed', failedMessage);
  }
}

/** Throws a 409 refusal unless the task's engine is Agentic AI, and AgenticEngineUnknownError when it cannot be read. */
export async function requireAgenticEngine(store, task) {
  if (!isQueueableTask(task)) {
    throw new AgenticRefusal('task-not-queueable', 400, 'This AI task cannot be queued for Agentic AI.');
  }
  if ((await engineForTask(store, task)) !== 'agentic') {
    throw new AgenticRefusal('engine-not-agentic', 409, 'This AI task runs on the cloud engine; set it to Agentic AI first.');
  }
}

/** The job named by the route, or the refusal. */
export async function routeJob(deps, request) {
  const id = String(request.params?.id || '');
  const job = isJobId(id) ? await readJob(deps.store, id) : null;
  return job ? { job } : { error: refuse(404, 'not-found') };
}

/** What the card may see of a job's result. */
const presentResult = (result) =>
  result
    ? {
        status: result.status || null,
        error: result.error?.code ? { code: result.error.code } : null,
        draft: result.draft || null,
        model: result.model || null,
      }
    : null;

/** What the card may see of a job: no prompt, no target beyond the content id, no lease. */
export function presentJob(job) {
  return {
    id: job.id,
    task: job.task,
    status: job.status,
    run: job.run,
    contentId: job.target?.contentId ?? job.contentId ?? null,
    createdAt: job.createdAt || null,
    queuedAt: job.queuedAt || null,
    attempts: job.attempts || 0,
    releases: job.releases || 0,
    lastClaimedAt: job.lastClaimedAt || null,
    finishedAt: job.finishedAt || null,
    result: presentResult(job.result),
  };
}
