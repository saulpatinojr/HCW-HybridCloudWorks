/**
 * brain-capture/signals-read.js — what the captures window says about the
 * news and about new areas (#2476, Part A, slice one, step 5). Reads only.
 *
 * Everything is counted from the stored records when the owner opens the
 * window, so there is no running total to go wrong. The news is small enough:
 * the ingest stores at most ten new items of a feed in one run.
 *
 * Saved links and ideas need no record of their own. The site stores them as
 * captures, and the router has already matched each against the same tag table
 * and kept the words it found, so they are read from there.
 */
import { CANDIDATE_TYPE } from './candidate.js';
import { MADE_BY_OWNER } from './make-note.js';
import { NEWS_SIGNAL_TYPE, SIGNAL_DAYS_KEPT, dayBefore, placeOf } from './news-signals.js';
import { OWN_IDEAS_RULE, SAVED_LINKS_RULE, wouldBeTags } from './shadow-rules.js';
import { askOwner } from './window-read.js';

/** Days of news shown, today included. */
export const NEWS_DAYS = 14;

/** The most records of news, and the most captures, read for one look; the newest are kept. */
export const MOST_NEWS = 3000;
export const MOST_CAPTURES = 1000;

/** The most new areas shown. */
export const MOST_AREAS = 10;

const NEWS = `SELECT TOP ${MOST_NEWS} c.tags, c.site, c.story FROM c WHERE c.ownerId = @owner AND c.type = "${NEWS_SIGNAL_TYPE}" AND c.day >= @from ORDER BY c.day DESC`;

const DECIDED = `SELECT TOP ${MOST_CAPTURES} c.kind, c.authorship, c.url, c.capturedAt, c.decision FROM c WHERE c.ownerId = @owner AND c.type = "${CANDIDATE_TYPE}" AND c.receivedAt >= @from ORDER BY c.receivedAt DESC`;

/** A decided capture in the parts that are counted: when, the tags its words point at, and its topics when no tag fits. */
function countable({ kind, authorship, url, capturedAt, decision }) {
  const { why, reason, proposedTerms } = decision || {};
  return {
    kind,
    authorship,
    at: Date.parse(capturedAt),
    day: String(capturedAt).slice(0, 10),
    tags: Object.keys(why || {}),
    topics: ['new-area', MADE_BY_OWNER].includes(reason) ? proposedTerms || [] : [],
    ...placeOf(url),
  };
}

const isSavedLink = ({ kind, address }) => kind === 'saved-url' && Boolean(address);

/** The owner's own idea: something said or noted in their words. Text an AI wrote is not one. */
const isOwnIdea = ({ kind, authorship }) => kind !== 'saved-url' && authorship !== 'ai-written';

/** For each tag, how many different stories, sites and saved links; the busiest first. */
export function countByTag(news, links) {
  const tags = new Map();
  const seen = (tag) => {
    if (!tags.has(tag)) tags.set(tag, { stories: new Set(), sites: new Set(), savedLinks: new Set() });
    return tags.get(tag);
  };
  for (const item of news)
    for (const tag of item.tags) {
      seen(tag).stories.add(item.story);
      seen(tag).sites.add(item.site);
    }
  for (const link of links) for (const tag of link.tags) seen(tag).savedLinks.add(link.address);
  return [...tags]
    .map(([tag, { stories, sites, savedLinks }]) => ({
      tag,
      stories: stories.size,
      sites: sites.size,
      savedLinks: savedLinks.size,
    }))
    .sort((a, b) => b.stories - a.stories || b.sites - a.sites || b.savedLinks - a.savedLinks || a.tag.localeCompare(b.tag));
}

/**
 * The counts and the shadow answer. The news has counts only, never a
 * verdict: its numbers are still the owner's to choose.
 *
 * @param {{ store: { queryDocs: Function }, ownerId: string, now: () => Date }} deps
 */
export async function readSignals(deps) {
  const now = deps.now();
  const from = dayBefore(now, NEWS_DAYS - 1);
  const [news, decided] = await Promise.all([
    askOwner(deps, NEWS, [{ name: '@from', value: from }]),
    askOwner(deps, DECIDED, [{ name: '@from', value: dayBefore(now, SIGNAL_DAYS_KEPT) }]),
  ]);
  const captures = decided.map(countable);
  const links = captures.filter(isSavedLink);
  const areas = wouldBeTags({ links, ideas: captures.filter(isOwnIdea) });
  return {
    newsDays: NEWS_DAYS,
    tags: countByTag(news, links.filter(({ day }) => day >= from)),
    cut: news.length === MOST_NEWS || decided.length === MOST_CAPTURES,
    areaDays: SIGNAL_DAYS_KEPT,
    areas: areas.slice(0, MOST_AREAS),
    moreAreas: areas.length > MOST_AREAS,
    rules: { savedLinks: SAVED_LINKS_RULE, ownIdeas: OWN_IDEAS_RULE },
  };
}
