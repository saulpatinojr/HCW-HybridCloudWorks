/**
 * jobs-sweeper.js — closes the known gap in lib/jobs.js: the job document is
 * written before the queue output binding sends the message, so a binding
 * failure leaves a job `queued` forever. Every 15 minutes this timer
 * re-enqueues jobs that have sat `queued` longer than STALE_QUEUED_MS and
 * stamps `requeuedAt`/`requeueCount` on them. Re-delivery is safe: the worker
 * claims a job with an etag-conditioned replace, so a duplicate message for a
 * job that did start is skipped.
 *
 * The same tick also sweeps the Agentic AI jobs (ADR 0052): a claimed job
 * whose lease ran out goes back to the queue (or fails after three tries),
 * and a job that waited past its task's limit expires. That step never
 * throws, so a problem there cannot stop the step above.
 *
 * And it checks the owner's Outlook calendar (lib/outlook-calendar/sync.js,
 * the owner's calendar design of 2026-12-28): with Outlook not connected that
 * is one small read. It never throws either. The same goes for the business
 * sign-in that the bookings are read with (lib/work-bookings/connection.js),
 * which is renewed once a day so that it does not run out.
 *
 * Same gating as every timer (schedulers.js): `FEATURE_FLAG_SCHEDULERS` as
 * the master switch and its own `FEATURE_FLAG_PLATFORM_JOB_SWEEPER`.
 */
import { app, output } from '@azure/functions';
import { createDoc, queryDocs, patchDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { createJobSweeper, JOBS_QUEUE } from '../lib/jobs.js';
import { sweepAgenticJobs } from '../lib/agentic/service.js';
import { createNotifier } from '../lib/notify.js';
import { syncOutlook } from '../lib/outlook-calendar/sync.js';
import { keepSignedIn } from '../lib/work-bookings/connection.js';

const queueOutput = output.storageQueue({
  queueName: JOBS_QUEUE,
  connection: 'AzureWebJobsStorage',
});

const enabled = () =>
  process.env.FEATURE_FLAG_SCHEDULERS !== 'false' &&
  process.env.FEATURE_FLAG_PLATFORM_JOB_SWEEPER === 'true';

app.timer('platformJobSweeper', {
  schedule: '0 */15 * * * *',
  extraOutputs: [queueOutput],
  handler: async (_timer, context) => {
    if (!enabled()) {
      context.log('platformJobSweeper: disabled (FEATURE_FLAG_PLATFORM_JOB_SWEEPER)');
      return;
    }
    const { requeued, reaped } = await createJobSweeper({
      store: { queryDocs, patchDoc },
      log: context,
    }).sweep();
    if (requeued.length) context.extraOutputs.set(queueOutput, requeued);
    const agentic = await sweepAgenticJobs({
      store: { queryDocs, patchDoc, readDoc, replaceDocIfMatch },
      now: () => new Date(),
      log: context,
    });
    if (agentic.lapsed > 0 || agentic.expired > 0) {
      context.log(
        `platformJobSweeper: Agentic AI put back or failed ${agentic.lapsed} lapsed job(s), expired ${agentic.expired}`
      );
    }
    const notify = createNotifier({ store: { readDoc, upsertDoc, patchDoc }, log: context }).notifyTelegram;
    await syncOutlook({ store: { createDoc, queryDocs, readDoc, replaceDocIfMatch }, log: context, notify });
    await keepSignedIn({ store: { createDoc, readDoc, replaceDocIfMatch }, log: context, notify });
    const msg =
      `platformJobSweeper: re-enqueued ${requeued.length} stale job(s), ` +
      `reaped ${reaped.length} abandoned running job(s)`;
    if (requeued.length > 0 || reaped.length > 0) {
      context.warn(msg);
    } else {
      context.log(msg);
    }
  },
});
