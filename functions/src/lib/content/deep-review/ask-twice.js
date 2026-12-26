/**
 * ask-twice.js — one paid run of the source check (sources.js): asked once more
 * only when that may help, and never past the end of the review.
 */
import { DeepReviewPassError, plainIfTimedOut } from './claims.js';

/** With less than this left a run could not finish, so none is started. */
const MIN_RUN_MS = 30_000;

/** Codes of an answer that came in the wrong shape: ours, and the router's for text that is not JSON. */
const WRONG_SHAPE = Object.freeze(['DEEP_REVIEW_PASS_FAILED', 'AI_ANSWER_NOT_JSON']);

/**
 * Whether asking again may help: a wrong shape, or the service being busy (429
 * or 5xx as the provider sent it). An error with any other code of ours was
 * decided for good: no credit, web search off, cut off, out of time.
 */
const worthAskingAgain = (error) =>
  WRONG_SHAPE.includes(error?.code) ||
  (!error?.code && (Number(error?.status) === 429 || Number(error?.status) >= 500));

const outOfTime = () =>
  new DeepReviewPassError(
    'The Deep review ran out of time before every claim was checked, so it stopped. Nothing was marked as checked. Run it again; if it stops again, review the draft in two parts.'
  );

/**
 * One paid run, asked once more when that may help. `run` is given the time
 * that is left, so the last one ends with the review and not after it.
 * `stopped` says that another batch has failed: the review is over, so nothing
 * more is started and paid for.
 */
export async function askTwice(run, { timeLeft, signal, stopped = () => false }) {
  const mayStart = () => {
    if (stopped()) throw new DeepReviewPassError('The Deep review had already stopped.');
    if (timeLeft() < MIN_RUN_MS) throw outOfTime();
  };
  mayStart();
  try {
    return await run(timeLeft());
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeLeft() < MIN_RUN_MS) throw outOfTime();
    if (!worthAskingAgain(error)) throw plainIfTimedOut(error);
  }
  mayStart();
  try {
    return await run(timeLeft());
  } catch (error) {
    if (signal?.aborted) throw error;
    throw timeLeft() < MIN_RUN_MS ? outOfTime() : plainIfTimedOut(error);
  }
}
