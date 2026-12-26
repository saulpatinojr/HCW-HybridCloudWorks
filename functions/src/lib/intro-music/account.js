/**
 * account.js — what every paid music request needs around it: the key, a plan
 * that may use the music, enough credits, and one record of what was spent,
 * a failed request's charge included.
 *
 * The music may be used in podcasts and online courses, with no credit line,
 * from the Starter plan up (the music terms, read 2026-12-26). The free plan
 * may not, so it is refused before anything is sent.
 */
import {
  ElevenLabsSpeechError,
  assertCreditsCover,
  invalidateSubscription,
} from '../listen-and-learn/speech/elevenlabs-account.js';
import { readSetting } from '../listen-and-learn/speech/read-setting.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} options
 * @param {number} options.needed credits
 * @param {string} options.what the thing the credits are for, as the refusal names it
 * @param {(spent: { credits: number, creditsEstimated: boolean }) => Promise<void>} [options.onSpent] told once
 * @param {(call: { key: string, fetchImpl: Function, sleep: Function, onBilled: (billed: number|null, how?: { estimated: boolean }) => void }) => Promise<object>} work
 * @returns {Promise<object>} what `work` answered, with `credits` and `creditsEstimated`
 */
export async function withMusicCredits(
  { needed, what, env = process.env, fetchImpl = fetch, sleep = wait, onSpent = async () => {} },
  work
) {
  const key = readSetting(env, 'ELEVENLABS_API_KEY');
  if (!key) throw new ElevenLabsSpeechError('ELEVENLABS_API_KEY is not configured');
  const subscription = await assertCreditsCover({ key, characters: needed, what, fetchImpl, sleep });
  if (subscription.freePlan) {
    throw new ElevenLabsSpeechError('Making music needs a paid ElevenLabs plan. Nothing was sent, so no credits were spent.');
  }
  let spent = null;
  const onBilled = (billed, { estimated = billed === null } = {}) => {
    spent = { credits: billed ?? needed, creditsEstimated: estimated };
  };
  try {
    const made = await work({ key, fetchImpl, sleep, onBilled });
    return { ...made, ...spent };
  } finally {
    invalidateSubscription(key);
    if (spent) await onSpent(spent);
  }
}
