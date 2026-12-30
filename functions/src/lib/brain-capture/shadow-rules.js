/**
 * brain-capture/shadow-rules.js — when the owner's rules for a new tag would
 * have been met (#2476, Part A, slice one, step 5). Nothing here does I/O,
 * and nothing acts on the answer: no tag is made from it.
 *
 * The owner's rulings of 2026-12-21, which are binding:
 *
 *   - **Saved links:** 4 different links on the same new topic, from at least
 *     2 sites, within 21 days.
 *   - **Own ideas:** the same new topic on 3 different days within 14 days.
 *   - The rule is met the moment the item that completes it lands, as long as
 *     the others are still inside the window. The window is a limit, never a
 *     waiting period. An item exactly as old as the window is still inside.
 *
 * There is no rule here for the news alone. The owner turned down the first
 * numbers proposed (8 stories, 3 publishers, 14 days) and has not chosen
 * others, so the news is counted and never judged.
 */
import { DEFAULT_TIME_ZONE } from '../wall-time.js';
import { DAY_MS } from './news-signals.js';

export const SAVED_LINKS_RULE = Object.freeze({ links: 4, sites: 2, days: 21 });
export const OWN_IDEAS_RULE = Object.freeze({ ideaDays: 3, days: 14 });

/** The day on the owner's own clock, so an evening's idea is not counted on the next day as it would be in UTC. */
const OWNER_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIME_ZONE, dateStyle: 'short' });

const different = (items, read) => new Set(items.map(read)).size;

/** Whether the items in one window are enough, for each rule. */
const ENOUGH = Object.freeze({
  'saved-links': (items) =>
    different(items, ({ address }) => address) >= SAVED_LINKS_RULE.links &&
    different(items, ({ site }) => site) >= SAVED_LINKS_RULE.sites,
  'own-ideas': (items) => different(items, ({ at }) => OWNER_DAY.format(at)) >= OWN_IDEAS_RULE.ideaDays,
});

/**
 * The time of the first item that completed the rule, or null when none did.
 *
 * @param {{ at: number }[]} items in any order; `at` in milliseconds
 * @param {number} days the length of the window
 * @param {(items: object[]) => boolean} enough
 */
export function firstMet(items, days, enough) {
  const inOrder = [...items].sort((a, b) => a.at - b.at);
  const completing = inOrder.find(({ at }, index) =>
    enough(inOrder.slice(0, index + 1).filter((earlier) => at - earlier.at <= days * DAY_MS)),
  );
  return completing ? completing.at : null;
}

/** The items under each of their topics. */
function byTopic(items) {
  const topics = new Map();
  for (const item of items) for (const topic of item.topics) topics.set(topic, [...(topics.get(topic) || []), item]);
  return [...topics];
}

const metBy = (rule, days, items) =>
  byTopic(items).map(([topic, found]) => ({ topic, rule, at: firstMet(found, days, ENOUGH[rule]) }));

/**
 * The new topics that would have become a tag, the latest first.
 *
 * @param {object} given
 * @param {{ at: number, topics: string[], address: string, site: string }[]} given.links saved links no tag fitted
 * @param {{ at: number, topics: string[] }[]} given.ideas the owner's own ideas no tag fitted
 * @returns {{ topic: string, rule: 'saved-links'|'own-ideas', metAt: string }[]}
 */
export function wouldBeTags({ links, ideas }) {
  return [...metBy('saved-links', SAVED_LINKS_RULE.days, links), ...metBy('own-ideas', OWN_IDEAS_RULE.days, ideas)]
    .filter(({ at }) => at !== null)
    .sort((a, b) => b.at - a.at || a.topic.localeCompare(b.topic))
    .map(({ topic, rule, at }) => ({ topic, rule, metAt: new Date(at).toISOString() }));
}
