/**
 * agentic/admin-handlers.js — the admin routes of Agentic AI (ADR 0052; the
 * job contract, section 7), for the Agentic AI card on the AI Engine page:
 *
 *   POST   cms/agentic/jobs                       editor       queue a job
 *   GET    cms/agentic/jobs                       editor       list jobs (no prompts)
 *   POST   cms/agentic/jobs/{id}/requeue          editor       Queue again, for a finished job
 *   POST   cms/agentic/jobs/{id}/cancel           editor       cancel a queued job
 *   GET    cms/agentic/status                     editor       what the card shows
 *   PUT    cms/agentic/engine                     super_admin  set a queueable task's engine
 *   POST   cms/agentic/workers/{workerId}/token   super_admin  make or replace a worker token
 *   DELETE cms/agentic/workers/{workerId}/token   super_admin  revoke it
 *
 * Every route takes the admin role guard. None is in the agent-key
 * allow-list (POLICY in agent-content/admin-access.js), so an agent key
 * reaches none of them; each route also refuses an agent user itself, in
 * case that list ever changes. A worker token is not a sign-in the admin
 * guard knows, so it is refused here too.
 *
 * A token's value is in one answer only, the one that made it, and is never
 * logged, stored or audited: the site keeps its SHA-256.
 */
import { randomUUID } from 'node:crypto';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isPreconditionFailed, isAlreadyExists } from '../cosmos-precondition.js';
import { isAgentUser } from '../agent-content/agent-keys.js';
import { recordMutationAudit } from '../audit.js';
import { isPublicDocument } from '../public-read-rules.js';
import { QUEUEABLE_TASKS, isQueueableTask, taskFor } from '../ai/tasks.js';
import { authoredMessage, errorFacts } from '../http/error-response.js';
import {
  AgenticEngineUnknownError,
  ENGINES,
  ENGINE_CONTAINER,
  ENGINE_DOC_ID,
  ENGINE_DOC_VERSION,
  ENGINE_LABELS,
  engineForTask,
  engineTasksOf,
  readEngineDoc,
} from './engine.js';
import { FINISHED_STATUSES, AGENTIC_JOBS_CONTAINER, cancelJob, isFinished, isJobId, requeueJob, unclaimJob } from './jobs.js';
import { QUEUE_TASKS } from './task-kinds.js';
import { AgenticRefusal, WRITE_TRIES, enqueueJob, note, readJob, updateJob } from './service.js';
import {
  TOKEN_RECORD_PREFIX,
  WORKER_STATUS_KIND,
  buildTokenRecord,
  generateWorkerToken,
  isWorkerId,
  presentTokenRecord,
} from './tokens.js';

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

const refuse = (status, code, message) => json(status, { error: code, ...(message ? { message } : {}) });

async function bodyOf(request) {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
}

const actorId = (user) => user?.oid || user?.sub || user?.id || 'unknown';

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

/** 409 unless the task's engine is Agentic AI. Throws AgenticEngineUnknownError when it cannot be read. */
async function requireAgenticEngine(store, task) {
  if (!isQueueableTask(task)) {
    throw new AgenticRefusal('task-not-queueable', 400, 'This AI task cannot be queued for Agentic AI.');
  }
  if ((await engineForTask(store, task)) !== 'agentic') {
    throw new AgenticRefusal('engine-not-agentic', 409, 'This AI task runs on the cloud engine; set it to Agentic AI first.');
  }
}

/** What the card may see of a job: no prompt, no target beyond the content id, no lease. */
export function presentJob(job) {
  const result = job.result
    ? {
        status: job.result.status || null,
        error: job.result.error?.code ? { code: job.result.error.code } : null,
        draft: job.result.draft || null,
        model: job.result.model || null,
      }
    : null;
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
    result,
  };
}

/** POST cms/agentic/jobs */
async function enqueue(deps, request, context) {
  const auth = await signedIn(deps, request, 'editor');
  if (auth.error) return auth.error;
  try {
    const body = await bodyOf(request);
    if (!body) return refuse(400, 'invalid-request', 'Body must be a JSON object.');
    const task = typeof body.task === 'string' ? body.task : 'socialCaption';
    const contentId = typeof body.contentId === 'string' ? body.contentId.trim() : '';
    if (!contentId) return refuse(400, 'invalid-request', 'contentId is required.');
    await requireAgenticEngine(deps.store, task);
    // Any title or summary in the body is ignored: the prompt is built from
    // the stored, live content record (service.js enqueueJob).
    const { job, alreadyQueued } = await enqueueJob(deps, {
      task,
      contentId,
      choice: { platforms: body.platforms, accountIds: body.accountIds },
      createdBy: actorId(auth.user),
    });
    if (alreadyQueued) {
      note(deps.log, 'enqueue', 'already-queued');
      return json(409, { error: 'already-queued', job: presentJob(job) });
    }
    return json(201, { job: presentJob(job) });
  } catch (error) {
    const answer = refusalAnswer(error);
    if (answer) {
      note(deps.log, 'enqueue', error.code || 'refused');
      return answer;
    }
    context.error?.('agentic enqueue: failed', errorFacts(error));
    return refuse(500, 'failed', 'The job could not be queued.');
  }
}

/** GET cms/agentic/jobs */
async function listJobs(deps, request, context) {
  const auth = await signedIn(deps, request, 'editor');
  if (auth.error) return auth.error;
  try {
    const rows = await deps.store.queryDocs(
      AGENTIC_JOBS_CONTAINER,
      'SELECT TOP 100 c.id, c.task, c.status, c.run, c.createdAt, c.queuedAt, c.attempts, c.releases, c.lastClaimedAt, c.finishedAt, c.result, c.target.contentId AS contentId FROM c ORDER BY c.createdAt DESC',
      []
    );
    return json(200, { jobs: rows.map(presentJob) });
  } catch (error) {
    context.error?.('agentic list: failed', errorFacts(error));
    return refuse(500, 'failed', 'The jobs could not be listed.');
  }
}

/** The job named by the route, or the refusal. */
async function routeJob(deps, request) {
  const id = String(request.params?.id || '');
  const job = isJobId(id) ? await readJob(deps.store, id) : null;
  return job ? { job } : { error: refuse(404, 'not-found') };
}

/** POST cms/agentic/jobs/{id}/requeue */
async function requeue(deps, request, context) {
  const auth = await signedIn(deps, request, 'editor');
  if (auth.error) return auth.error;
  try {
    const found = await routeJob(deps, request);
    if (found.error) return found.error;
    const { job } = found;
    if (!isFinished(job)) return refuse(409, 'job-not-finished', 'Only a finished job can be queued again.');
    await requireAgenticEngine(deps.store, job.task);
    const kind = QUEUE_TASKS[job.task];
    const content = await deps.store.readDoc('content', job.target?.contentId, job.target?.contentId);
    if (!kind || !content || !isPublicDocument(content)) {
      return refuse(409, 'content-not-live', 'Only a live piece of content can be queued for Agentic AI.');
    }
    // The prompt is rebuilt from the live content; where the draft goes
    // stays the job's frozen target.
    const { request: rebuilt } = kind.build(content, {
      platforms: job.target.platforms,
      accountIds: job.target.accountIds,
    });
    const nowMs = deps.now().getTime();
    const written = await updateJob(deps, job, (current) =>
      isFinished(current) && current.run === job.run ? requeueJob(current, { request: rebuilt, nowMs }) : null
    );
    if (!written) return refuse(409, 'job-changed', 'The job changed while it was being queued again. Refresh and try again.');
    return json(200, { job: presentJob(written) });
  } catch (error) {
    const answer = refusalAnswer(error);
    if (answer) return answer;
    context.error?.('agentic requeue: failed', errorFacts(error));
    return refuse(500, 'failed', 'The job could not be queued again.');
  }
}

/** POST cms/agentic/jobs/{id}/cancel */
async function cancel(deps, request, context) {
  const auth = await signedIn(deps, request, 'editor');
  if (auth.error) return auth.error;
  try {
    const found = await routeJob(deps, request);
    if (found.error) return found.error;
    const nowMs = deps.now().getTime();
    let refusal = null;
    const written = await updateJob(deps, found.job, (current) => {
      if (current.status === 'queued') return cancelJob(current, nowMs);
      refusal =
        current.status === 'claimed'
          ? refuse(409, 'job-claimed', 'A job the worker has claimed cannot be cancelled.')
          : refuse(409, 'already-finished', 'The job has already finished.');
      return null;
    });
    if (!written) return refusal || refuse(409, 'job-changed', 'The job changed. Refresh and try again.');
    return json(200, { job: presentJob(written) });
  } catch (error) {
    context.error?.('agentic cancel: failed', errorFacts(error));
    return refuse(500, 'failed', 'The job could not be cancelled.');
  }
}

/** The engines as stored, or null with `engineReadable: false` when the read fails. */
async function storedEngines(store) {
  try {
    return { engines: engineTasksOf(await readEngineDoc(store)), engineReadable: true };
  } catch {
    return { engines: null, engineReadable: false };
  }
}

/** GET cms/agentic/status */
async function status(deps, request, context) {
  const auth = await signedIn(deps, request, 'editor');
  if (auth.error) return auth.error;
  try {
    const { store } = deps;
    const [workers, tokens, depth, queued, finished, engine] = await Promise.all([
      store.queryDocs('admin_config', 'SELECT c.workerId, c.lastSeenAt, c.model, c.workerVersion FROM c WHERE c.kind = @kind', [
        { name: '@kind', value: WORKER_STATUS_KIND },
      ]),
      store.queryDocs('admin_config', 'SELECT c.workerId, c.createdAt, c.expiresAt FROM c WHERE STARTSWITH(c.id, @prefix)', [
        { name: '@prefix', value: TOKEN_RECORD_PREFIX },
      ]),
      store.queryDocs(AGENTIC_JOBS_CONTAINER, "SELECT VALUE COUNT(1) FROM c WHERE c.status = 'queued'", []),
      store.queryDocs(AGENTIC_JOBS_CONTAINER, "SELECT TOP 100 c.queuedAt, c.createdAt FROM c WHERE c.status = 'queued'", []),
      store.queryDocs(
        AGENTIC_JOBS_CONTAINER,
        'SELECT TOP 50 c.task, c.status, c.finishedAt FROM c WHERE ARRAY_CONTAINS(@finished, c.status) ORDER BY c.createdAt DESC',
        [{ name: '@finished', value: FINISHED_STATUSES }]
      ),
      storedEngines(store),
    ]);
    const oldestQueuedAt =
      queued
        .map((row) => row.queuedAt || row.createdAt)
        .filter(Boolean)
        .sort()[0] || null;
    const lastJob =
      finished.filter((row) => row.finishedAt).sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)))[0] ||
      null;
    return json(200, {
      workers: workers.map((w) => ({
        workerId: w.workerId,
        lastSeenAt: w.lastSeenAt || null,
        model: w.model || null,
        workerVersion: w.workerVersion || null,
      })),
      tokens: tokens.map(presentTokenRecord),
      queue: { depth: Number(depth[0]) || 0, oldestQueuedAt },
      lastJob,
      engines: engine.engines,
      engineReadable: engine.engineReadable,
      queueableTasks: QUEUEABLE_TASKS.map((id) => ({ id, label: taskFor(id)?.label || id })),
      labels: ENGINE_LABELS,
    });
  } catch (error) {
    context.error?.('agentic status: failed', errorFacts(error));
    return refuse(500, 'failed', 'The Agentic AI status could not be read.');
  }
}

/** Write one task's engine under the document's ETag (or create the document). */
async function writeEngine(deps, task, engine, actor) {
  const { store } = deps;
  const stamp = deps.now().toISOString();
  for (let attempt = 0; attempt < WRITE_TRIES; attempt += 1) {
    const doc = await readEngineDoc(store);
    const tasks = { ...engineTasksOf(doc), [task]: engine };
    const next = { ...(doc || {}), id: ENGINE_DOC_ID, version: ENGINE_DOC_VERSION, tasks, updatedAt: stamp, updatedBy: actor };
    try {
      if (!doc) return { before: null, after: await store.createDoc(ENGINE_CONTAINER, next) };
      return { before: doc, after: await store.replaceDocIfMatch(ENGINE_CONTAINER, next) };
    } catch (error) {
      if (!isPreconditionFailed(error) && !isAlreadyExists(error)) throw error;
    }
  }
  throw new AgenticRefusal('cosmos-conflict', 409, 'The engine setting changed while it was being saved. Try again.');
}

/** PUT cms/agentic/engine */
async function setEngine(deps, request, context) {
  const auth = await signedIn(deps, request, 'super_admin');
  if (auth.error) return auth.error;
  try {
    const body = await bodyOf(request);
    const task = body?.task;
    const engine = body?.engine;
    if (typeof task !== 'string' || !isQueueableTask(task)) {
      return refuse(400, 'task-not-queueable', 'Only a queueable AI task may be given an engine.');
    }
    if (!ENGINES.includes(engine)) return refuse(400, 'invalid-engine', `engine must be one of: ${ENGINES.join(', ')}.`);
    const { before, after } = await writeEngine(deps, task, engine, actorId(auth.user));
    await recordMutationAudit(deps.store, {
      action: 'agentic_engine_set',
      actor: auth.user,
      resource: `${ENGINE_CONTAINER}:${ENGINE_DOC_ID}`,
      before: before ? { tasks: engineTasksOf(before) } : null,
      after: { tasks: engineTasksOf(after) },
      now: deps.now,
      uuid: randomUUID,
      context,
    });
    // What the server read back, never what the page sent.
    return json(200, { engines: engineTasksOf(await readEngineDoc(deps.store)) });
  } catch (error) {
    const answer = refusalAnswer(error);
    if (answer) return answer;
    context.error?.('agentic engine: failed', errorFacts(error));
    return refuse(500, 'failed', 'The engine could not be saved.');
  }
}

/** Every token record of one worker. */
const tokenRecordsOf = (store, workerId) =>
  store.queryDocs('admin_config', 'SELECT * FROM c WHERE STARTSWITH(c.id, @prefix) AND c.workerId = @workerId', [
    { name: '@prefix', value: TOKEN_RECORD_PREFIX },
    { name: '@workerId', value: workerId },
  ]);

/** Put back any job the worker holds, with no attempt and no release counted. */
async function releaseWorkerJobs(deps, workerId) {
  const held = await deps.store.queryDocs(
    AGENTIC_JOBS_CONTAINER,
    "SELECT * FROM c WHERE c.status = 'claimed' AND c.claim.workerId = @workerId",
    [{ name: '@workerId', value: workerId }]
  );
  let released = 0;
  for (const job of held) {
    const written = await updateJob(deps, job, (current) =>
      current.status === 'claimed' && current.claim?.workerId === workerId ? unclaimJob(current) : null
    );
    if (written) released += 1;
  }
  return released;
}

/** The worker named by the route, or the refusal. */
function routeWorker(request) {
  const workerId = String(request.params?.workerId || '');
  return isWorkerId(workerId)
    ? { workerId }
    : { error: refuse(400, 'invalid-worker', 'A worker name is lower-case letters, digits and dashes, up to 40.') };
}

/** POST cms/agentic/workers/{workerId}/token: make, or replace. Shown once. */
async function makeToken(deps, request, context) {
  const auth = await signedIn(deps, request, 'super_admin');
  if (auth.error) return auth.error;
  try {
    const worker = routeWorker(request);
    if (worker.error) return worker.error;
    const { workerId } = worker;
    const token = generateWorkerToken();
    const record = buildTokenRecord({ token, workerId, actor: actorId(auth.user), now: deps.now });
    await deps.store.createDoc('admin_config', record);
    // The old token stops at once: its record is deleted after the new one exists.
    const old = (await tokenRecordsOf(deps.store, workerId)).filter((row) => row.id !== record.id);
    for (const row of old) await deps.store.deleteDoc('admin_config', row.id, ADMIN_CONFIG_PARTITION);
    await recordMutationAudit(deps.store, {
      action: old.length ? 'agentic_worker_token_replaced' : 'agentic_worker_token_made',
      actor: auth.user,
      resource: `agentic-worker:${workerId}`,
      before: null,
      after: presentTokenRecord(record),
      now: deps.now,
      uuid: randomUUID,
      context,
    });
    return json(200, {
      token,
      workerId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      replaced: old.length > 0,
      message: 'This is the only time the token is shown. Store it on the worker computer now.',
    });
  } catch (error) {
    context.error?.('agentic token: failed', errorFacts(error));
    return refuse(500, 'failed', 'The token could not be made.');
  }
}

/** DELETE cms/agentic/workers/{workerId}/token: revoke, and put back the worker's job. */
async function revokeToken(deps, request, context) {
  const auth = await signedIn(deps, request, 'super_admin');
  if (auth.error) return auth.error;
  try {
    const worker = routeWorker(request);
    if (worker.error) return worker.error;
    const { workerId } = worker;
    const records = await tokenRecordsOf(deps.store, workerId);
    for (const row of records) await deps.store.deleteDoc('admin_config', row.id, ADMIN_CONFIG_PARTITION);
    const releasedJobs = await releaseWorkerJobs(deps, workerId);
    if (records.length) {
      await recordMutationAudit(deps.store, {
        action: 'agentic_worker_token_revoked',
        actor: auth.user,
        resource: `agentic-worker:${workerId}`,
        before: records.map(presentTokenRecord),
        after: null,
        now: deps.now,
        uuid: randomUUID,
        context,
      });
    }
    return json(200, { revoked: records.length, releasedJobs });
  } catch (error) {
    context.error?.('agentic revoke: failed', errorFacts(error));
    return refuse(500, 'failed', 'The token could not be revoked.');
  }
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {object} deps.store - readDoc, createDoc, replaceDocIfMatch, patchDoc, queryDocs, deleteDoc, upsertDoc
 * @param {() => Date} [deps.now]
 * @param {{ warn?: Function }} [deps.log]
 */
export function createAgenticAdminHandlers({ guard, store, now = () => new Date(), log = console }) {
  const deps = { guard, store, now, log };
  return {
    enqueue: (request, context) => enqueue(deps, request, context),
    listJobs: (request, context) => listJobs(deps, request, context),
    requeue: (request, context) => requeue(deps, request, context),
    cancel: (request, context) => cancel(deps, request, context),
    status: (request, context) => status(deps, request, context),
    setEngine: (request, context) => setEngine(deps, request, context),
    makeToken: (request, context) => makeToken(deps, request, context),
    revokeToken: (request, context) => revokeToken(deps, request, context),
  };
}
