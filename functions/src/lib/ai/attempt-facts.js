/**
 * attempt-facts.js — what a usage row says about the attempt behind it
 * (router.js tryChain writes it, usage.js stores it): how long the provider
 * took, where it stood in the task's chain, whether it was a backup, and why
 * the step before it failed.
 *
 * Every reason is one of four fixed words, never a provider's message, so a
 * row carries no text anybody typed or any model wrote.
 */

/** Why an attempt failed, as the one word a usage row may carry. */
export const ATTEMPT_FAILURES = Object.freeze(['timeout', 'refused', 'cut-off', 'error']);

/** The provider said no to the request itself: bad request, too large, cannot process. */
const REQUEST_REFUSED = Object.freeze([400, 413, 422]);

/** A router timeout (408) or a spent time budget. */
const timedOut = (error) => Number(error?.status) === 408 || error?.code === 'AI_BUDGET_EXHAUSTED';

/** An answer the check turned away (answer-check.js), or a request the provider refused. */
const wasRefused = (error) => error?.answerUnusable === true || REQUEST_REFUSED.includes(Number(error?.status));

/**
 * The word for one failure:
 *   - `timeout`  we stopped waiting for the provider;
 *   - `cut-off`  it answered, and the answer ended at the length limit;
 *   - `refused`  it declined, a filter withheld the answer, the answer was
 *                empty or in the wrong shape, or it refused the request;
 *   - `error`    anything else: a bad key, a missing model, a busy service.
 *
 * @param {unknown} error - what the attempt threw
 * @returns {'timeout'|'refused'|'cut-off'|'error'}
 */
export function failureCode(error) {
  if (timedOut(error)) return 'timeout';
  if (error?.answerKind === 'cut-off') return 'cut-off';
  return wasRefused(error) ? 'refused' : 'error';
}

/**
 * Mark the usage entries one step of a chain produced. There is normally
 * one; a step that was retried and billed twice marks both with the step's
 * whole time.
 *
 * @param {object[]} entries - the entries this step added
 * @param {object} facts
 * @param {number} facts.elapsedMs - the step's time, its retries included
 * @param {number} facts.position - 1 for the task's first provider
 * @param {unknown} [facts.previous] - what the step before this one threw
 * @param {unknown} [facts.error] - what this step threw, when it failed
 */
export function stampAttempt(entries, { elapsedMs, position, previous = null, error = null }) {
  const facts = {
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    chainPosition: position,
    ...(position > 1 ? { fallback: true } : {}),
    ...(previous ? { fallbackReason: failureCode(previous) } : {}),
    ...(error ? { failure: failureCode(error) } : {}),
  };
  for (const entry of entries) Object.assign(entry, facts);
}
