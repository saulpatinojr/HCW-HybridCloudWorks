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
import { createPublicSettingRead } from '../public-setting-read.js';
import { LABS_PUBLIC_CONFIG_ID } from './public-settings.js';

/** Five minutes, like the newsletter signup box. */
export const HOST_REFERRAL_CACHE_SECONDS = 300;

/** The only thing this route may say, from a normalized settings value. */
export const hostReferralFrom = (settings) => ({
  hostReferralUrl: settings.hostReferralUrl,
});

export const DEFAULT_HOST_REFERRAL = Object.freeze({ hostReferralUrl: '' });

/**
 * GET /api/public/labs/host-referral
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 */
export function createHostReferralHandler({ store }) {
  return createPublicSettingRead({
    store,
    setting: 'labs-public',
    configId: LABS_PUBLIC_CONFIG_ID,
    project: hostReferralFrom,
    fallback: DEFAULT_HOST_REFERRAL,
    cacheSeconds: HOST_REFERRAL_CACHE_SECONDS,
    logName: 'getHostReferral',
    servingWhat: 'no referral link',
    settingsWhat: 'labs settings',
  });
}
