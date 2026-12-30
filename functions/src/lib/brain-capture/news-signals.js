/**
 * brain-capture/news-signals.js — counting what the news is about, in shadow
 * (#2476, Part A, slice one, step 5). "In shadow" means it counts and does
 * nothing else: no note, no tag, no draft, no AI call and no message.
 *
 * The RSS ingest (rss/ingest.js) hands over the items a run saw for the first
 * time, once its own work is done. An item whose title and summary hold a
 * word of the router's own tag table (tag-registry.js, whole words only)
 * becomes one small record in the brain's private container, in the owner's
 * partition. The record holds no title, no text and no address: only the
 * site's name, the day, the tags, and two hashes (one-way fingerprints), one
 * of the address and one of the title, so the same story told by two sites
 * is one story. Nothing is added up here: signals-read.js counts the records
 * when the owner opens the captures window.
 *
 * An item is counted once: its record's id is made from its address, and a
 * second create of the same id is refused by the database.
 *
 * Words no tag has ("a new topic") are not counted for the news. Finding them
 * well needs more than word matching, and that is left for a later step.
 */
import { RECORDS, digest } from '../brain/model.js';
import { normalizeTitleForDedup, normalizeUrlForDedup } from '../cms/content-dedup.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { keywordHits } from './tag-registry.js';

/** Type of the stored record, and the prefix of its id (reserved in brain/model.js). */
export const NEWS_SIGNAL_TYPE = 'news-signal';
export const NEWS_SIGNAL_ID_PREFIX = 'newssignal_';

/**
 * Days a record is kept. OPEN: the owner has not decided this (#2476); 90 is
 * the recommendation. The container has its own expiry switched off
 * (infra/cosmos-containers.json, `default_ttl`), so today nothing deletes an
 * old record and the window simply does not read it. Each record carries its
 * age limit, so they go by themselves if that switch is ever turned on.
 */
export const SIGNAL_DAYS_KEPT = 90;

/** How long one run may spend counting. The ingest is finished by then, and its job must not run out of time over a count. */
export const COUNT_FOR_MS = 30 * 1000;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The day (UTC) `days` before `now`, as `YYYY-MM-DD`. */
export const dayBefore = (now, days = 0) => new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);

/** An address in the one form it is compared in, and the site it is on; null when it is not a web address. */
export function placeOf(url) {
  const address = /^https?:/i.test(url || '') ? normalizeUrlForDedup(url) : null;
  return address ? { address, site: new URL(address).hostname } : null;
}

/** The day an item belongs to: the day it was published, never later than today; today when it gives none. */
function dayOf(publishedAt, now) {
  const ms = Date.parse(publishedAt || '');
  return dayBefore(Number.isNaN(ms) || ms > now.getTime() ? now : new Date(ms));
}

/**
 * The record for one news item, or null when there is nothing to count: no
 * web address, no word of any tag, or a day further back than records are kept.
 *
 * @param {{ url: string, title: string, summary?: string, publishedAt?: string }} item
 * @param {Date} now
 */
export function newsSignalOf({ url, title, summary, publishedAt }, now) {
  const place = placeOf(url);
  const tags = Object.keys(keywordHits(`${title || ''}\n${summary || ''}`));
  const day = dayOf(publishedAt, now);
  if (!place || !tags.length || day < dayBefore(now, SIGNAL_DAYS_KEPT)) return null;
  return {
    id: `${NEWS_SIGNAL_ID_PREFIX}${digest(place.address).slice(0, 40)}`,
    type: NEWS_SIGNAL_TYPE,
    site: place.site,
    day,
    tags,
    // A title with no plain letters in it cannot be compared, so its story is its address.
    story: digest(normalizeTitleForDedup(title) || place.address).slice(0, 16),
    ttl: (SIGNAL_DAYS_KEPT * DAY_MS) / 1000,
  };
}

/** Store one record; one that is there already was counted before and is left as it is. */
async function storeOnce({ createDoc, ownerId }, signal) {
  try {
    await createDoc(RECORDS, { ...signal, ownerId });
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
  }
}

/**
 * What the RSS ingest calls with a run's new items. It is given one storage
 * verb, a create, so it can read nothing of the brain. It answers nothing. A
 * failed write throws and ends the count, and the ingest catches it. What is
 * left of a run that failed or took too long is not counted later: a missing
 * item in a shadow count is not worth a second mechanism.
 *
 * @param {{ createDoc: Function, ownerId: string, now?: () => Date }} deps
 * @returns {(items: object[], options?: { signal?: AbortSignal|null }) => Promise<void>}
 */
export function createNewsCounter({ createDoc, ownerId, now = () => new Date() }) {
  if (!ownerId) throw new Error('createNewsCounter: the brain owner is not configured');
  return async (items, { signal = null } = {}) => {
    const started = now();
    const signals = items.map((item) => newsSignalOf(item, started)).filter(Boolean);
    for (const one of signals) {
      if (signal?.aborted || now().getTime() - started.getTime() > COUNT_FOR_MS) return;
      await storeOnce({ createDoc, ownerId }, one);
    }
  };
}
