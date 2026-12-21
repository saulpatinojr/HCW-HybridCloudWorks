/**
 * agentic/admin-jobs.js — the editor's job routes on the Agentic AI card
 * (ADR 0052; the job contract, section 7):
 *
 *   POST cms/agentic/jobs                queue a job
 *   GET  cms/agentic/jobs                list jobs (no prompts)
 *   POST cms/agentic/jobs/{id}/requeue   Queue again, for a finished job
 *   POST cms/agentic/jobs/{id}/cancel    cancel a queued job
 *
 * A prompt is always built from the stored, live content record, never from
 * text a caller sends.
 */
import { isPublicDocument } from '../public-read-rules.js';
import { AGENTIC_JOBS_CONTAINER, cancelJob, isFinished, requeueJob } from './jobs.js';
import { QUEUE_TASKS } from './task-kinds.js';
import { AgenticRefusal, assertPayloadFits, enqueueJob, note, updateJob } from './service.js';
import { actorId, adminRoute, bodyOf, json, presentJob, refuse, requireAgenticEngine, routeJob } from './admin-common.js';

/** POST cms/agentic/jobs */
export const enqueue = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'editor',
    failedLine: 'agentic enqueue: failed',
    failedMessage: 'The job could not be queued.',
    refusalStep: 'enqueue',
    run: async (auth) => {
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
      if (alreadyQueued) note(deps.log, 'enqueue', 'already-queued');
      return alreadyQueued ? json(409, { error: 'already-queued', job: presentJob(job) }) : json(201, { job: presentJob(job) });
    },
  });

/** GET cms/agentic/jobs */
export const listJobs = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'editor',
    failedLine: 'agentic list: failed',
    failedMessage: 'The jobs could not be listed.',
    run: async () => {
      const rows = await deps.store.queryDocs(
        AGENTIC_JOBS_CONTAINER,
        'SELECT TOP 100 c.id, c.task, c.status, c.run, c.createdAt, c.queuedAt, c.attempts, c.releases, c.lastClaimedAt, c.finishedAt, c.result, c.target.contentId AS contentId FROM c ORDER BY c.createdAt DESC',
        []
      );
      return json(200, { jobs: rows.map(presentJob) });
    },
  });

/**
 * The prompt of a finished job, built again from its live content. A job
 * with no target, a content record that is gone or no longer live, and a
 * request over the size limit are refused, as on enqueue.
 */
async function rebuiltRequest(store, job) {
  const kind = QUEUE_TASKS[job.task];
  const contentId = job.target?.contentId;
  const content = kind && typeof contentId === 'string' && contentId ? await store.readDoc('content', contentId, contentId) : null;
  if (!content || !isPublicDocument(content)) {
    throw new AgenticRefusal('content-not-live', 409, 'Only a live piece of content can be queued for Agentic AI.');
  }
  // Where the draft goes stays the job's frozen target.
  const { request } = kind.build(content, { platforms: job.target.platforms, accountIds: job.target.accountIds });
  assertPayloadFits(request);
  return request;
}

/** POST cms/agentic/jobs/{id}/requeue */
export const requeue = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'editor',
    failedLine: 'agentic requeue: failed',
    failedMessage: 'The job could not be queued again.',
    run: async () => {
      const found = await routeJob(deps, request);
      if (found.error) return found.error;
      const { job } = found;
      if (!isFinished(job)) return refuse(409, 'job-not-finished', 'Only a finished job can be queued again.');
      await requireAgenticEngine(deps.store, job.task);
      const rebuilt = await rebuiltRequest(deps.store, job);
      const nowMs = deps.now().getTime();
      const written = await updateJob(deps, job, (current) =>
        isFinished(current) && current.run === job.run ? requeueJob(current, { request: rebuilt, nowMs }) : null
      );
      return written
        ? json(200, { job: presentJob(written) })
        : refuse(409, 'job-changed', 'The job changed while it was being queued again. Refresh and try again.');
    },
  });

/** Why a job that is not queued cannot be cancelled. */
const cancelRefusal = (job) =>
  job.status === 'claimed'
    ? refuse(409, 'job-claimed', 'A job the worker has claimed cannot be cancelled.')
    : refuse(409, 'already-finished', 'The job has already finished.');

/** POST cms/agentic/jobs/{id}/cancel */
export const cancel = (deps, request, context) =>
  adminRoute(deps, request, context, {
    role: 'editor',
    failedLine: 'agentic cancel: failed',
    failedMessage: 'The job could not be cancelled.',
    run: async () => {
      const found = await routeJob(deps, request);
      if (found.error) return found.error;
      const nowMs = deps.now().getTime();
      let refusal = null;
      const written = await updateJob(deps, found.job, (current) => {
        if (current.status === 'queued') return cancelJob(current, nowMs);
        refusal = cancelRefusal(current);
        return null;
      });
      if (written) return json(200, { job: presentJob(written) });
      return refusal || refuse(409, 'job-changed', 'The job changed. Refresh and try again.');
    },
  });
