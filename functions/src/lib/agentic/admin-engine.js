/**
 * agentic/admin-engine.js — what the Agentic AI card shows, and the engine
 * picker (ADR 0052; the job contract, section 7):
 *
 *   GET cms/agentic/status   editor        workers, tokens (dates only), queue, engines
 *   PUT cms/agentic/engine   super_admin   set a queueable task's engine
 */
import { randomUUID } from 'node:crypto';
import { isPreconditionFailed, isAlreadyExists } from '../cosmos-precondition.js';
import { recordMutationAudit } from '../audit.js';
import { QUEUEABLE_TASKS, isQueueableTask, taskFor } from '../ai/tasks.js';
import { ENGINES, ENGINE_CONTAINER, ENGINE_DOC_ID, ENGINE_DOC_VERSION, ENGINE_LABELS, engineTasksOf, readEngineDoc } from './engine.js';
import { FINISHED_STATUSES, AGENTIC_JOBS_CONTAINER } from './jobs.js';
import { AgenticRefusal, WRITE_TRIES } from './service.js';
import { TOKEN_RECORD_KIND, TOKEN_RECORD_PREFIX, WORKER_STATUS_KIND, presentTokenRecord } from './tokens.js';
import { actorId, adminRoute, bodyOf, json, refuse } from './admin-common.js';

/** The engines as stored, or null with `engineReadable: false` when the read fails. */
async function storedEngines(store) {
  try {
    return { engines: engineTasksOf(await readEngineDoc(store)), engineReadable: true };
  } catch {
    return { engines: null, engineReadable: false };
  }
}

/** The six reads the card needs, in parallel. */
function readCardRows(store) {
  return Promise.all([
    store.queryDocs('admin_config', 'SELECT c.workerId, c.lastSeenAt, c.model, c.workerVersion FROM c WHERE c.kind = @kind', [
      { name: '@kind', value: WORKER_STATUS_KIND },
    ]),
    store.queryDocs(
      'admin_config',
      'SELECT c.workerId, c.createdAt, c.expiresAt FROM c WHERE STARTSWITH(c.id, @prefix) AND c.kind = @kind',
      [
        { name: '@prefix', value: TOKEN_RECORD_PREFIX },
        { name: '@kind', value: TOKEN_RECORD_KIND },
      ]
    ),
    store.queryDocs(AGENTIC_JOBS_CONTAINER, "SELECT VALUE COUNT(1) FROM c WHERE c.status = 'queued'", []),
    store.queryDocs(AGENTIC_JOBS_CONTAINER, "SELECT TOP 100 c.queuedAt, c.createdAt FROM c WHERE c.status = 'queued'", []),
    store.queryDocs(
      AGENTIC_JOBS_CONTAINER,
      'SELECT TOP 50 c.task, c.status, c.finishedAt FROM c WHERE ARRAY_CONTAINS(@finished, c.status) ORDER BY c.createdAt DESC',
      [{ name: '@finished', value: FINISHED_STATUSES }]
    ),
    storedEngines(store),
  ]);
}

/** The earliest time a queued job was queued, or null. */
const oldestQueuedAtOf = (queued) =>
  queued
    .map((row) => row.queuedAt || row.createdAt)
    .filter(Boolean)
    .sort()[0] || null;

/** The most recently finished job, or null. */
const lastJobOf = (finished) =>
  finished.filter((row) => row.finishedAt).sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)))[0] || null;

const presentWorker = (w) => ({
  workerId: w.workerId,
  lastSeenAt: w.lastSeenAt || null,
  model: w.model || null,
  workerVersion: w.workerVersion || null,
});

/** GET cms/agentic/status */
export const status = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'editor',
    failedLine: 'agentic status: failed',
    failedMessage: 'The Agentic AI status could not be read.',
    run: async () => {
      const [workers, tokens, depth, queued, finished, engine] = await readCardRows(deps.store);
      return json(200, {
        workers: workers.map(presentWorker),
        tokens: tokens.map(presentTokenRecord),
        queue: { depth: Number(depth[0]) || 0, oldestQueuedAt: oldestQueuedAtOf(queued) },
        lastJob: lastJobOf(finished),
        engines: engine.engines,
        engineReadable: engine.engineReadable,
        queueableTasks: QUEUEABLE_TASKS.map((id) => ({ id, label: taskFor(id)?.label || id })),
        labels: ENGINE_LABELS,
      });
    },
  });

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

/** The refusal for a body that does not name a queueable task and a known engine, or null. */
function engineBodyRefusal(body) {
  if (typeof body?.task !== 'string' || !isQueueableTask(body.task)) {
    return refuse(400, 'task-not-queueable', 'Only a queueable AI task may be given an engine.');
  }
  if (!ENGINES.includes(body.engine)) return refuse(400, 'invalid-engine', `engine must be one of: ${ENGINES.join(', ')}.`);
  return null;
}

/** PUT cms/agentic/engine */
export const setEngine = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'super_admin',
    failedLine: 'agentic engine: failed',
    failedMessage: 'The engine could not be saved.',
    run: async (auth) => {
      const body = await bodyOf(request);
      const refusal = engineBodyRefusal(body);
      if (refusal) return refusal;
      const { before, after } = await writeEngine(deps, body.task, body.engine, actorId(auth.user));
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
    },
  });
