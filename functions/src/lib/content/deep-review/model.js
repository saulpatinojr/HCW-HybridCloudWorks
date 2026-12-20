/**
 * model.js — what a Deep review is, as stored on the draft, and the one rule
 * that turns it into "may this be published?" (ADR 0051).
 *
 * The review lives on the content document under `deepReview`. Its writer is
 * the `deep-review` job (functions/deep-review-jobs.js) and nothing else: the
 * field is protected in content-update-validation.js, so no save from a page
 * or an agent key can turn a verdict into another one.
 *
 * The gate. A review that says CHANGES_REQUIRED, a review that failed, and a
 * review that is still running all stop a publish. A review that failed is
 * never read as a pass: the old critique did exactly that (a broken call was
 * `pass`), and that is the thing this replaced. A draft with no review at all
 * is not stopped here; the owner decides when a draft needs one.
 */
import { createHash } from 'node:crypto';
import { getPrimaryContentBody } from '../../cms/content-quality.js';
import { getContractBody, getPublishContract } from '../../cms/publish-contracts.js';

export const DEEP_REVIEW_VERSION = 1;
export const DEEP_REVIEW_JOB_TYPE = 'deep-review';

export const VERDICTS = Object.freeze({
  SIGN_OFF: 'SIGN_OFF',
  SIGN_OFF_WITH_FIXES: 'SIGN_OFF_WITH_FIXES',
  CHANGES_REQUIRED: 'CHANGES_REQUIRED',
});

/** Most serious first; the order findings are listed in. */
export const SEVERITIES = Object.freeze(['high', 'medium', 'low', 'note']);
export const AREAS = Object.freeze(['facts', 'code', 'voice', 'format', 'consistency', 'integrity']);
export const CLAIM_STATUSES = Object.freeze(['verified', 'incorrect', 'unverified', 'opinion']);

/**
 * A job runs for at most 15 minutes (its timeoutMs); a review still marked
 * running five minutes after that died without writing its end, and is read
 * as failed.
 */
export const RUNNING_STALE_MS = 20 * 60 * 1000;

/** Clock drift a start time may have; one further in the future was not written by the job. */
const FUTURE_SLACK_MS = 5 * 60 * 1000;

/**
 * True while a `running` review may still be running: started, not more than
 * 20 minutes ago, and not in the future (a start time the job did not write).
 */
export function isLiveRun(review, nowMs) {
  const started = Date.parse(review?.startedAt || '');
  if (!Number.isFinite(started)) return false;
  return nowMs - started <= RUNNING_STALE_MS && started - nowMs <= FUTURE_SLACK_MS;
}

/**
 * The text a review reads: title, subtitle and body. The body is the one the
 * publish gate reads (content-quality.js buildContentQualityReport), so the
 * review and the gate judge the same words.
 */
export function reviewedText(doc = {}) {
  const contract = getPublishContract(doc.publishTarget || doc.type || doc.contentType);
  return {
    title: String(doc.Title || doc.title || '').trim(),
    // The Drafts page keeps its subtitle in Summary (cms/drafts.js toDraftView),
    // and the pages hash the same fields in the same order (DeepReviewPanel).
    subtitle: String(doc.Summary || doc.summary || doc.subtitle || doc.Subtitle || '').trim(),
    body: String(getContractBody(doc, contract) || getPrimaryContentBody(doc) || ''),
  };
}

/** A short fingerprint of the reviewed text, so a page can tell the draft changed after its review. */
export function contentHashOf(doc = {}) {
  const { title, subtitle, body } = reviewedText(doc);
  return createHash('sha256').update(`${title}\n${subtitle}\n${body}`).digest('hex').slice(0, 16);
}

/**
 * Where this draft's review stands, for the gate and the pages.
 *
 * @param {object} doc - the content document
 * @param {() => Date} [now]
 * @returns {{ state: 'none'|'running'|'complete'|'failed', verdict: string|null, stale: boolean,
 *   blocks: boolean, reason: string|null, finishedAt: string|null }}
 */
export function deepReviewState(doc = {}, now = () => new Date()) {
  const review = doc?.deepReview;
  if (!review || typeof review !== 'object') {
    return { state: 'none', verdict: null, stale: false, blocks: false, reason: null, finishedAt: null };
  }
  const stale = Boolean(review.contentHash) && review.contentHash !== contentHashOf(doc);
  const finishedAt = review.finishedAt || null;
  if (review.status === 'running') {
    if (!isLiveRun(review, now().getTime())) {
      return {
        state: 'failed',
        verdict: null,
        stale,
        blocks: true,
        reason: 'The last Deep review stopped before it finished. Run it again before publishing.',
        finishedAt,
      };
    }
    return {
      state: 'running',
      verdict: null,
      stale,
      blocks: true,
      reason: 'A Deep review of this draft is still running. Publish once it has finished.',
      finishedAt,
    };
  }
  if (review.status === 'failed') {
    return {
      state: 'failed',
      verdict: null,
      stale,
      blocks: true,
      reason: 'The last Deep review failed, and a failed review does not count as a pass. Run it again before publishing.',
      finishedAt,
    };
  }
  const verdict = Object.values(VERDICTS).includes(review.verdict) ? review.verdict : null;
  if (verdict === VERDICTS.CHANGES_REQUIRED) {
    const count = Number(review.summary?.blocking) || 0;
    return {
      state: 'complete',
      verdict,
      stale,
      blocks: true,
      reason: `The Deep review asked for changes (${count} blocking finding${count === 1 ? '' : 's'}). Fix them and run the review again${stale ? '; the text has changed since, so the new run will read your fixes' : ''}.`,
      finishedAt,
    };
  }
  if (!verdict) {
    return {
      state: 'failed',
      verdict: null,
      stale,
      blocks: true,
      reason: 'The last Deep review has no verdict. Run it again before publishing.',
      finishedAt,
    };
  }
  return { state: 'complete', verdict, stale, blocks: false, reason: null, finishedAt };
}

/** The publish gate's sentence, or null when the review lets the publish go on. */
export function deepReviewRefusal(doc, now) {
  const state = deepReviewState(doc, now);
  return state.blocks ? state.reason : null;
}
