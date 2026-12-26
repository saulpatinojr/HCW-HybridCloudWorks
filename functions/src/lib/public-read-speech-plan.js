/**
 * public-read-speech-plan.js: was this audio made on ElevenLabs' free plan?
 * That plan has no commercial licence, so such audio is never public. The
 * reasons and the sentences are in podcast/speech-licence.js.
 *
 * It imports nothing on purpose: the public read rules use it, and tests in
 * other folders load those rules with everything they import.
 */

const FREE_TIER = 'free';
const FREE_STATUSES = new Set(['free', 'free_disabled']);

/** Whether a plan is the free one, from what the subscription says. */
export function isFreePlan({ tier, status } = {}) {
  return (
    String(tier || '').toLowerCase() === FREE_TIER ||
    FREE_STATUSES.has(String(status || '').toLowerCase())
  );
}

/**
 * Whether the transcript's stored audio was rendered by ElevenLabs on the
 * free plan, or on a plan that was not recorded.
 *
 * Only stored audio counts: a transcript with no `audioPath` puts nothing of
 * ElevenLabs's on the feed, and the host step skips it as `no_audio`.
 *
 * @param {object} doc a `podcast_transcripts` document
 */
export function renderedOnFreePlan(doc) {
  if (!doc?.audioPath || doc.speechProvider !== 'elevenlabs') return false;
  if (doc.speechFreePlan === true) return true;
  if (doc.speechFreePlan === false) return isFreePlan({ tier: doc.speechTier });
  return true;
}
