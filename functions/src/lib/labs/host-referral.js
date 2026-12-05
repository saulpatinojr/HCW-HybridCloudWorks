/**
 * host-referral.js — GET /api/public/labs/host-referral (owner decision
 * 2026-12-05): the owner's referral link for the server the Hybrid Lab host
 * runs on, which the public labs pages show as one disclosed, sponsored line
 * (frontend HostReferral.jsx). The link is set on Admin → Labs → Settings and
 * stored in admin_config/labs_public (public-settings.js), never in a file.
 *
 * Anonymous, because every visitor to a labs page asks. Safe, because the
 * answer is a projection of exactly one field, `{ hostReferralUrl }`, built
 * by naming it, never by copying the settings document.
 *
 * It never fails the page. A store error, a missing document or a document
 * that does not validate all answer 200 with an empty link, which hides the
 * line: a settings outage can only take the line away, never show a wrong
 * one. Why the empty link was served is written to the log, not the answer.
 *
 * Same posture as public/newsletter/signup-config: no rate limit (one point
 * read of a small document, and cached) and a five-minute public
 * Cache-Control, so an owner's change reaches visitors within minutes.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { presentSetting } from '../platform-settings.js';
import { errorFacts } from '../http/error-response.js';
import { LABS_PUBLIC_CONFIG_ID } from './public-settings.js';

/** Five minutes, like the newsletter signup box. */
export const HOST_REFERRAL_CACHE_SECONDS = 300;

/** The only thing this route may say, from a normalized settings value. */
export const hostReferralFrom = (settings) => ({
  hostReferralUrl: settings.hostReferralUrl,
});

export const DEFAULT_HOST_REFERRAL = Object.freeze({ hostReferralUrl: '' });

const answer = (body) => ({
  status: 200,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': `public, max-age=${HOST_REFERRAL_CACHE_SECONDS}`,
  },
  body: JSON.stringify(body),
});

/**
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 */
export function createHostReferralHandler({ store }) {
  /** GET /api/public/labs/host-referral */
  return async function getHostReferral(_request, context) {
    let presented;
    try {
      const doc = await store.readDoc(
        'admin_config',
        LABS_PUBLIC_CONFIG_ID,
        ADMIN_CONFIG_PARTITION
      );
      presented = presentSetting('labs-public', doc);
    } catch (error) {
      context?.warn?.(
        `getHostReferral: settings read failed, serving no referral link: ${errorFacts(error)}`
      );
      return answer({ ...DEFAULT_HOST_REFERRAL });
    }
    if (presented.stored === 'invalid') {
      // The problem names a field, never a stored value, so it is safe to log.
      context?.warn?.(
        `getHostReferral: stored labs settings do not validate, serving no referral link: ${presented.problem}`
      );
    }
    return answer(hostReferralFrom(presented.value));
  };
}
