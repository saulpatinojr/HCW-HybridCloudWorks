/**
 * brain-capture-jobs.js — the capture router's platform job (#2476, Part A,
 * slice one, step 2). Registration only: the run is
 * lib/brain-capture/route-job.js, the decisions lib/brain-capture/router.js.
 *
 * `super_admin` to queue by hand through enqueueJob: the job decides a
 * capture's outcome and can write a private Second Brain note, which no
 * route below the owner's own does. The intake route writes these jobs
 * itself, so nobody needs to queue one by hand.
 */
import { randomUUID } from 'node:crypto';
import * as store from '../lib/cosmos-client.js';
import { JobFailedError, registerJobType } from '../lib/jobs.js';
import { createBrainRepository, cosmosBrainBatch } from '../lib/brain/repository.js';
import { createSourceService } from '../lib/brain/sources.js';
import { brainOwnerOf } from '../lib/brain-capture/handlers.js';
import { createPageReader } from '../lib/brain-capture/page-words.js';
import { createCaptureRouter } from '../lib/brain-capture/router.js';
import { ROUTE_JOB_MAX_PAYLOAD_BYTES, ROUTE_JOB_TYPE, runRouteJob } from '../lib/brain-capture/route-job.js';

registerJobType(ROUTE_JOB_TYPE, {
  role: 'super_admin',
  description: 'Route one Second Brain capture: admit it as a private note, hold it as proposed, or drop it.',
  maxPayloadBytes: ROUTE_JOB_MAX_PAYLOAD_BYTES,
  timeoutMs: 2 * 60 * 1000,
  worker: (payload, { context, now, enqueue, signal }) => {
    const ownerId = brainOwnerOf(process.env);
    if (!ownerId) throw new JobFailedError('The Second Brain is not switched on for this site, so no capture is routed.');
    const repo = createBrainRepository(store, ownerId, cosmosBrainBatch);
    const readPage = createPageReader({ log: context });
    const router = createCaptureRouter({ store, repo, sources: createSourceService(repo), ownerId, readPage, now });
    return runRouteJob(payload, { router, store, now, uuid: randomUUID, enqueue, signal, log: context });
  },
});
