/**
 * index.js — one Deep review of one draft (ADR 0051).
 *
 * Reads the draft once, runs the rule checks (checks.js), the claim list
 * (claims.js) and the editorial read (editorial.js) side by side, checks the
 * claims against documentation (sources.js), and returns the review to store
 * under `deepReview`. Nothing here writes: the job does (deep-review-jobs.js).
 * A thrown error means the review failed, and the job stores it as failed.
 */
import { deterministicFindings } from './checks.js';
import { extractClaims, plainIfTimedOut } from './claims.js';
import { reviewEditorial } from './editorial.js';
import { checkClaims } from './sources.js';
import { claimFindings, orderFindings, summarize, verdictFor } from './verdict.js';
import { DEEP_REVIEW_VERSION, contentHashOf, reviewedText } from './model.js';

export { deepReviewRefusal, deepReviewState, DEEP_REVIEW_JOB_TYPE, VERDICTS } from './model.js';

/** Tokens and dollars across every model call of the review. */
export function usageTotals(usage) {
  const totals = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, models: [] };
  for (const row of usage) {
    totals.calls += 1;
    totals.inputTokens += Number(row.promptTokens) || 0;
    totals.outputTokens += Number(row.completionTokens) || 0;
    totals.costUsd += Number(row.costUsd) || 0;
    const name = `${row.provider}/${row.model}`;
    if (row.model && !totals.models.includes(name)) totals.models.push(name);
  }
  totals.costUsd = Math.round(totals.costUsd * 10000) / 10000;
  return totals;
}

/**
 * @param {object} deps
 * @param {object} deps.doc - the content document
 * @param {{ generateJsonResponse: Function, generateResearchedJsonResponse: Function }} deps.ai
 * @param {() => Date} [deps.now]
 * @param {number} [deps.timeLimitMs] - what the job gives the review; every paid run is held to what is left of it
 * @param {AbortSignal} [deps.signal]
 * @returns {Promise<object>} the review, status `complete`
 */
export async function runDeepReview({ doc, ai, now = () => new Date(), timeLimitMs = Infinity, signal }) {
  const endsAt = now().getTime() + timeLimitMs;
  const timeLeft = () => endsAt - now().getTime();
  const text = reviewedText(doc);
  const contentHash = contentHashOf(doc);
  const usage = [];

  const rules = deterministicFindings({ doc, title: text.title, body: text.body });
  const [listed, editorial] = await Promise.all([
    extractClaims({ ai, text, signal, usageOut: usage }),
    reviewEditorial({ ai, text, signal, usageOut: usage }),
  ]).catch((error) => {
    throw plainIfTimedOut(error);
  });
  const checked = await checkClaims({ ai, claims: listed.claims, body: text.body, timeLeft, signal, usageOut: usage });

  const findings = orderFindings([...rules, ...claimFindings(checked.claims), ...editorial]);
  return {
    version: DEEP_REVIEW_VERSION,
    status: 'complete',
    finishedAt: now().toISOString(),
    contentHash,
    verdict: verdictFor(findings),
    summary: { ...summarize(checked.claims, findings), truncated: listed.truncated },
    findings,
    claims: checked.claims,
    sources: checked.sources,
    usage: usageTotals(usage),
    error: null,
  };
}
