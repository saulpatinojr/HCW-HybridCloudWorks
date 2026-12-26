/**
 * job.js — the `deep-review` job's work, with its dependencies passed in so it
 * can be tested without Cosmos or a model (ADR 0051).
 *
 * One job reviews one draft:
 *   1. refuse a missing id, a missing draft, a draft with too little text, and
 *      a draft whose review is already running (a second press while the
 *      first runs would pay twice for the same answer);
 *   2. mark the review `running`, with the job id and the start time;
 *   3. run it, and store the review `complete`;
 *   4. on any error, store it `failed` with the error's stored sentence, and
 *      fail the job. A failed review blocks publishing (model.js).
 *
 * The write is a patch of the one `deepReview` field, so it changes nothing
 * else on the draft. It does change the draft's version: a page that still
 * holds the old version and saves will be told someone else saved, and keeps
 * its text (the drafts page's conflict banner), which is the safe outcome.
 */
import { storedFailure } from '../../http/error-response.js';
import { JobFailedError } from '../../job-model.js';
import { DEEP_REVIEW_VERSION, contentHashOf, isLiveRun, reviewedText } from './model.js';
import { runDeepReview } from './index.js';
import { MIN_REVIEW_WORDS } from './claims.js';

const MAX_ID_CHARS = 200;
/** Below this the review has little to check and the readiness rubric already refuses the post. */
export { MIN_REVIEW_WORDS } from './claims.js';

/** The payload rule: `{ contentId }`. */
export function parseDeepReviewPayload(payload) {
  const contentId = typeof payload?.contentId === 'string' ? payload.contentId.trim() : '';
  if (!contentId) return { error: 'contentId is required.' };
  if (contentId.length > MAX_ID_CHARS) return { error: 'contentId is too long.' };
  return { value: { contentId } };
}

const words = (text) => (String(text).match(/\S+/g) || []).length;

/** Why this draft may not be reviewed now, or null. */
export function deepReviewJobRefusal(doc, contentId, { jobId, now }) {
  if (!doc) return `No draft with id ${contentId} was found.`;
  const { body } = reviewedText(doc);
  if (words(body) < MIN_REVIEW_WORDS) {
    return `This draft has fewer than ${MIN_REVIEW_WORDS} words, so there is nothing for a Deep review to check yet.`;
  }
  const current = doc.deepReview;
  if (current?.status === 'running' && current.jobId !== jobId && isLiveRun(current, now().getTime())) {
    return 'A Deep review of this draft is already running. Wait for it to finish.';
  }
  return null;
}

/**
 * @param {object} payload
 * @param {object} deps
 * @param {{ readDoc: Function, patchDoc: Function }} deps.store
 * @param {object} deps.ai - generateJsonResponse and generateResearchedJsonResponse
 * @param {{ id?: string }} [deps.job]
 * @param {() => Date} [deps.now]
 * @param {number} [deps.timeLimitMs] - the review's part of the job's limit
 * @param {AbortSignal} [deps.signal]
 * @param {{ log?: Function }} [deps.log]
 * @returns {Promise<object>} the job's small result
 */
export async function runDeepReviewJob(payload, { store, ai, job = {}, now = () => new Date(), timeLimitMs, signal, log } = {}) {
  const parsed = parseDeepReviewPayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);
  const { contentId } = parsed.value;
  const jobId = job?.id || null;

  const doc = await store.readDoc('content', contentId, contentId).catch(() => null);
  const refusal = deepReviewJobRefusal(doc, contentId, { jobId, now });
  if (refusal) throw new JobFailedError(refusal);

  const startedAt = now().toISOString();
  await store.patchDoc('content', contentId, {
    deepReview: { version: DEEP_REVIEW_VERSION, status: 'running', jobId, startedAt, contentHash: contentHashOf(doc) },
  });

  try {
    const review = await runDeepReview({ doc, ai, now, timeLimitMs, signal });
    await store.patchDoc('content', contentId, { deepReview: { ...review, jobId, startedAt } });
    // Counts only in the log: no claim text or draft title (#1635).
    log?.log?.(
      `deep-review: ${review.verdict}, ${review.summary.claims} claims, ${review.findings.length} findings, $${review.usage.costUsd}`
    );
    return { contentId, verdict: review.verdict, summary: review.summary, costUsd: review.usage.costUsd };
  } catch (error) {
    // Stored through the door (#945): the job's own authored sentence, or the
    // fixed one with the error's code; never a model's or provider's words.
    const sentence = storedFailure(error, 'The Deep review could not finish.');
    try {
      await store.patchDoc('content', contentId, {
        deepReview: {
          version: DEEP_REVIEW_VERSION,
          status: 'failed',
          jobId,
          startedAt,
          finishedAt: now().toISOString(),
          contentHash: contentHashOf(doc),
          verdict: null,
          error: sentence,
        },
      });
    } catch {
      // A write after the job's own timeout is refused by design; the review
      // then stays `running` and model.js reads it as failed after 20 minutes.
    }
    // runJob stores an authored error as written and anything else as its
    // safe sentence with the code, so the original error is the one to throw.
    throw error;
  }
}
