/**
 * Two entries for one event: which pairs the Speaking page asks about.
 *
 * An event can be listed twice: once by the Community Days directory and
 * once by the owner, or twice by hand. The page asks about a pair when
 * THE NAMES ARE AT LEAST 60% ALIKE (owner request 2026-12-23; the owner can
 * ask for closer names, or turn the question off, on the Settings tab) and THE DATES
 * COULD BE THE SAME EVENT'S. The dates matter because the directory lists
 * hundreds of events with near-identical names ("Example Day Oslo",
 * "Example Day Rome"); on names alone the page would ask about most of them.
 *
 * An entry with no date could match any of them, so it is held to 70% and
 * asked about only against the name most like its own, and not again once
 * the owner has kept it apart from one.
 *
 * Two directory events are held to more: a shared day and the same city. The
 * directory rarely lists one event twice, and its names repeat the most.
 *
 * Everything here is pure. What the owner answers is stored by
 * useEventMerge.js, on the entry itself: `mergedFrom` (the entries it stands
 * for) and `notDuplicateOf` (the ones that are different events). The server's
 * side of both is functions/src/lib/admin-identity/speaker-event-merges.js.
 */
import { storedSessionizeId, toInputDate } from '@/lib/speakingEvents';
import { addDays, eventRange, isDay, isDropped, rangesOverlap } from './applyModel';
import { safeString } from './eventModel';

/** How alike two names must be to ask, from 0 to 1. */
export const NAME_MATCH = 0.6;
/** The same, when one of the two has no date to compare. */
export const UNDATED_MATCH = 0.7;
/** How many days apart two entries for one event may be dated. */
export const DAYS_APART = 7;

export const DIRECTORY = 'community-days';
export const TALK = 'talk';
/** The key an entry is remembered by, as the server stores it. */
export const entryKey = (source, id) => `${source}:${id}`;

/** A name as it is compared: letters and digits only, without the year. */
function comparableName(name) {
  const words = String(name ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return (
    words
      .replace(/\b(19|20)\d{2}\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || words
  );
}

/** Each pair of neighbouring characters in a name, with how often it occurs. */
function letterPairs(name) {
  const pairs = new Map();
  for (const word of comparableName(name).split(' ')) {
    for (let i = 0; i < Math.max(word.length - 1, word.length ? 1 : 0); i += 1) {
      const pair = word.slice(i, i + 2);
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
  }
  return pairs;
}

const sizeOf = (pairs) => [...pairs.values()].reduce((sum, count) => sum + count, 0);

function likeness(a, b) {
  const total = sizeOf(a) + sizeOf(b);
  if (total === 0) return 0;
  let shared = 0;
  for (const [pair, count] of a) shared += Math.min(count, b.get(pair) ?? 0);
  return (2 * shared) / total;
}

/** How alike two names are, from 0 to 1: the share of letter pairs they have in common. */
export const nameSimilarity = (a, b) => likeness(letterPairs(a), letterPairs(b));

/** A stored talk as one side of a pair. */
export function talkEntry(stored) {
  const id = stored._docId ?? stored.id;
  const day = toInputDate(stored.date);
  return {
    key: entryKey(TALK, id),
    source: TALK,
    id,
    title: safeString(stored.eventName) || safeString(stored.name) || 'Untitled event',
    range: eventRange({ startDate: day, endDate: toInputDate(stored.endDate) }),
    stored,
  };
}

/** A directory event as one side of a pair. */
export function directoryEntry(event) {
  return {
    key: entryKey(DIRECTORY, event.id),
    source: DIRECTORY,
    id: event.id,
    title: event.title,
    range: eventRange(event),
    event,
  };
}

/** The directory events the tab knows: the listed ones, then the saved ones no longer listed. */
export const directoryEvents = (events, saved) => [
  ...(events ?? []),
  ...(saved ?? [])
    .filter((note) => note.event)
    .map((note) => ({ ...note.event, id: note.eventId, note })),
];

const mergedList = (stored) => (Array.isArray(stored?.mergedFrom) ? stored.mergedFrom : []);

/** The ids of the directory events that a stored talk stands for. */
export function mergedDirectoryIds(storedTalks) {
  const ids = new Set();
  for (const stored of storedTalks ?? []) {
    for (const entry of mergedList(stored)) if (entry?.source === DIRECTORY) ids.add(entry.id);
  }
  return ids;
}

/** Whether two ranges could be one event's: within DAYS_APART, or either has no date. */
export function datesCouldMatch(a, b) {
  if (!a || !b) return true;
  return rangesOverlap(
    { start: addDays(a.start, -DAYS_APART), end: addDays(a.end, DAYS_APART) },
    b
  );
}

/** An entry a calendar file made: importing the file again finds it by its id. */
const isImported = (entry) => entry.source === TALK && String(entry.id).startsWith('ics-');

/**
 * Which of the owner's two entries is kept. The imported one, because
 * importing its file again would bring it back, and it alone holds a last day.
 */
const inOrder = (a, b) =>
  b.source === TALK && isImported(b) && !isImported(a) ? { a: b, b: a } : { a, b };

/** Whether the owner already kept this entry apart from another. */
const wasKeptApart = (entry) =>
  Array.isArray(entry.stored?.notDuplicateOf) && entry.stored.notDuplicateOf.length > 0;

const sameText = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

function couldBeOneEvent(a, b) {
  if (a.source === DIRECTORY && b.source === DIRECTORY) {
    return rangesOverlap(a.range, b.range) && sameText(a.event.city, b.event.city);
  }
  return datesCouldMatch(a.range, b.range);
}

const saidDifferent = (a, b) =>
  Array.isArray(a.stored?.notDuplicateOf) && a.stored.notDuplicateOf.includes(b.key);

/** The name a pair is remembered by, whichever way round it is. */
export const pairKey = (a, b) => [a.key, b.key].sort().join('|');

/** The entries to compare: the owner's own, then the directory's. */
function comparedEntries({ talks, events, saved, today }) {
  const merged = mergedDirectoryIds(talks);
  const isOver = ({ range }) => isDay(today) && Boolean(range) && range.end < today;
  const own = (talks ?? [])
    .filter((stored) => storedSessionizeId(stored) === null)
    .map(talkEntry)
    .filter((entry) => !isOver(entry));
  const listed = directoryEvents(events, saved)
    .filter((event) => !merged.has(event.id) && !isDropped(event.note?.status))
    .map(directoryEntry);
  return [...own, ...listed];
}

const undatedOf = ({ a, b }) => [a, b].filter((entry) => !entry.range);

/** Whether the owner has already answered that these two are different. */
const isAnswered = (a, b, keptApart) =>
  keptApart.has(pairKey(a, b)) ||
  saidDifferent(a, b) ||
  saidDifferent(b, a) ||
  undatedOf({ a, b }).some(wasKeptApart);

/** How alike two names must be to ask about this pair, when dated ones must be `match` alike. */
const barFor = (pair, match) =>
  undatedOf(pair).length > 0 ? Math.max(UNDATED_MATCH, match) : match;

/** The pairs, most alike first, with each undated entry in its first pair only. */
function onePerUndated(pairs) {
  const asked = new Set();
  return pairs.filter((pair) => {
    const keys = undatedOf(pair).map((entry) => entry.key);
    if (keys.some((key) => asked.has(key))) return false;
    keys.forEach((key) => asked.add(key));
    return true;
  });
}

/**
 * The pairs to ask about, most alike first. The owner's own entry is always
 * side `a` when the other is the directory's.
 *
 * Left out: a talk Sessionize lists (its details come from there), a
 * directory event a talk already stands for, one the owner marked Declined or
 * Not going, and a pair the owner said are different events (`keptApart`
 * holds the pairs of two directory events, which have no stored talk to say
 * it on).
 *
 * @param {{ talks?: object[], events?: object[], saved?: object[], keptApart?: Set<string>, today?: string, percent?: number }} rows
 *   `percent` is the owner's setting: how alike the names must be, 0 to ask about none.
 *   `today` leaves out talks that are over; without it, past talks are compared too.
 */
export function duplicatePairs({ keptApart = new Set(), percent = NAME_MATCH * 100, ...rows }) {
  if (percent === 0) return [];
  const entries = comparedEntries(rows).map((entry) => ({
    entry,
    letters: letterPairs(entry.title),
  }));
  const found = entries.flatMap(({ entry: a, letters }, index) =>
    entries
      .slice(index + 1)
      .filter(({ entry: b }) => couldBeOneEvent(a, b) && !isAnswered(a, b, keptApart))
      .map(({ entry: b, letters: others }) => ({
        key: pairKey(a, b),
        ...inOrder(a, b),
        score: likeness(letters, others),
      }))
      .filter((pair) => pair.score >= barFor(pair, percent / 100))
  );
  return onePerUndated(found.sort((x, y) => y.score - x.score));
}
