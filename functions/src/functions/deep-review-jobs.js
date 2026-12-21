/**
 * deep-review-jobs.js — the Deep review as a platform job (ADR 0051).
 *
 * A review is two model passes and a dozen researched calls, two to four
 * minutes, so the Drafts editor and the Review Queue enqueue `deep-review`
 * through the generic `enqueueJob` route and poll it (frontend lib/jobs.js),
 * and the worker runs here under the non-HTTP timeout. The work is
 * lib/content/deep-review/job.js; the review itself is stored on the draft.
 * `editor`, because reviewing is what the editor role does everywhere else
 * (transitionContentStatus, the drafts routes) and the job publishes nothing.
 */
import { readDoc, patchDoc } from '../lib/cosmos-client.js';
import { generateJsonResponse, generateResearchedJsonResponse } from '../lib/ai/router.js';
import { registerJobType } from '../lib/jobs.js';
import { DEEP_REVIEW_JOB_TYPE } from '../lib/content/deep-review/model.js';
import { runDeepReviewJob } from '../lib/content/deep-review/job.js';

registerJobType(DEEP_REVIEW_JOB_TYPE, {
  role: 'editor',
  description:
    'Deep review of one draft: list its claims, check each against official documentation, review its code, voice and format, and store one verdict on the draft.',
  maxPayloadBytes: 512,
  // Two passes plus up to eight batches of two researched calls (each up to
  // 180 s, three at a time, one retry each) fit inside this.
  timeoutMs: 15 * 60 * 1000,
  worker: (payload, { context, job, signal }) =>
    runDeepReviewJob(payload, {
      store: { readDoc, patchDoc },
      ai: { generateJsonResponse, generateResearchedJsonResponse },
      job,
      signal,
      log: context,
    }),
});
