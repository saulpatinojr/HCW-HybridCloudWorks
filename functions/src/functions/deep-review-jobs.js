/**
 * deep-review-jobs.js — the Deep review as a platform job (ADR 0051).
 *
 * A review is two model passes and up to a dozen researched calls, several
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

/**
 * The job's limit, and the part of it the review itself may use: the last 30
 * seconds are for storing the result or the reason it failed.
 *
 * How the review fits: the claim list and the editorial read run side by side
 * and end within 5.5 minutes (tasks.js, deepReview `backgroundMs`). What is
 * left, at least 9 minutes, goes to the source check, and each of its runs is
 * told how much of that remains. When it is used up the review stops with a
 * sentence that says so, instead of being killed by the job's own limit.
 */
const JOB_LIMIT_MS = 15 * 60 * 1000;
export const REVIEW_LIMIT_MS = JOB_LIMIT_MS - 30_000;

registerJobType(DEEP_REVIEW_JOB_TYPE, {
  role: 'editor',
  description:
    'Deep review of one draft: list its claims, check each against official documentation, review its code, voice and format, and store one verdict on the draft.',
  maxPayloadBytes: 512,
  timeoutMs: JOB_LIMIT_MS,
  worker: (payload, { context, job, signal }) =>
    runDeepReviewJob(payload, {
      store: { readDoc, patchDoc },
      ai: { generateJsonResponse, generateResearchedJsonResponse },
      job,
      timeLimitMs: REVIEW_LIMIT_MS,
      signal,
      log: context,
    }),
});
