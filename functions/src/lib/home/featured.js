/**
 * featured.js — GET /api/public/home/featured: which items the home page
 * features, as the owner chose them on Admin → Platform settings → Content
 * defaults. Stored in admin_config/home_featured (featured-settings.js),
 * never in a file.
 *
 * Anonymous, because every visitor to the home page asks. Safe, because the
 * answer is built by naming each field of each reference (a provider, a
 * slug, an id: all of them part of public addresses already), never by
 * copying the settings document.
 *
 * It never fails the page. A store error, a missing document or one that
 * does not validate all answer 200 with empty lists, and an empty list
 * means "show the site's default": a settings outage can only put the
 * default back, never show a wrong item. Why the empty answer was served is
 * written to the log, not the answer.
 *
 * The same posture as public/labs/host-referral: no rate limit (one point
 * read of a small document, and cached) and a five-minute public
 * Cache-Control, so an owner's change reaches visitors within minutes.
 */
import { createPublicSettingRead } from '../public-setting-read.js';
import { HOME_FEATURED_SECTIONS, HOME_FEATURED_SECTION_NAMES } from '../public-read-rules.js';
import { HOME_FEATURED_CONFIG_ID, emptyHomeFeatured } from './featured-settings.js';

/** Five minutes, like the labs referral link. */
export const HOME_FEATURED_CACHE_SECONDS = 300;

/** One section's references, each rebuilt from its named fields alone. */
const refsOf = (settings, name) =>
  (settings[name] ?? []).map((ref) =>
    Object.fromEntries(HOME_FEATURED_SECTIONS[name].keys.map((key) => [key, ref[key]]))
  );

/** The only thing this route may say, from a normalized settings value. */
export const homeFeaturedFrom = (settings) =>
  Object.fromEntries(HOME_FEATURED_SECTION_NAMES.map((name) => [name, refsOf(settings, name)]));

export const DEFAULT_HOME_FEATURED = Object.freeze(emptyHomeFeatured());

/**
 * GET /api/public/home/featured
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 */
export function createHomeFeaturedHandler({ store }) {
  return createPublicSettingRead({
    store,
    setting: 'home-featured',
    configId: HOME_FEATURED_CONFIG_ID,
    project: homeFeaturedFrom,
    fallback: DEFAULT_HOME_FEATURED,
    cacheSeconds: HOME_FEATURED_CACHE_SECONDS,
    logName: 'getHomeFeatured',
    servingWhat: 'the default home page items',
    settingsWhat: 'home page settings',
  });
}
