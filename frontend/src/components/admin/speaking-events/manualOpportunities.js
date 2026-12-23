/**
 * The owner's own speaking events, as rows of the "Future Events" tab
 * (owner request 2026-11-25, docs/runbooks/future-events-manual-entries-2026-11-25.md).
 *
 * WHERE THEY COME FROM. Not a new read. The Speaking hub already reads every
 * stored speaker event once (`cms/speakerevents`, useSpeakingData.js) and
 * hands the tab the ones Sessionize does not list (`rows.manualEntries`).
 * This file turns those into rows shaped like the Community Days rows, so
 * the tab's existing rules (days left, clash marks, the calendar, the search
 * box) apply to them unchanged. The Community Days read stays one route
 * (useApplyEvents.js, ADR 0045) and is not touched.
 *
 * WHICH ENTRIES. Every one with a status stored on the row itself, whatever
 * the status. Until 2026-12-23 only an Idea was listed, so choosing any other
 * status made the row, and its Edit button, vanish from the tab; the owner
 * must always be able to change a status again. A Declined or Not going entry
 * is listed in its own section (closedEvents.js). A row with NO status is
 * still never listed: it may be a Sessionize talk that was paired by name,
 * with no id, and while Sessionize cannot be reached it lands among the
 * manual entries.
 *
 * A Proposed or Accepted entry is also one of the owner's own talks
 * (applyModel's `ownTalks`). The clash rule and the calendar count it there
 * and only there (`isCommittedRow`), so it never clashes with itself.
 *
 * NOT A SESSIONIZE RECORD. The hub's `manualEntries` are the stored rows
 * no live Sessionize event matched, and while Sessionize cannot be reached
 * that is every stored row, Sessionize overrides included. A row that
 * carries a Sessionize id is one of the owner's Sessionize talks, not an
 * entry the owner typed in, and its Edit would open the manual-entry form,
 * whose save rewrites the record's name and date. So it is never listed here.
 *
 * STILL TO COME. An entry whose last day has passed is left out whatever its
 * status says: this tab is for events still to come. An entry with no date stays listed (the owner has not set one yet).
 *
 * NO DOUBLES. An entry with the same name as a Community Days event (listed,
 * or saved and no longer listed) in the same year is left out: the directory's
 * row already shows that event, with its notes and estimate. The year matters
 * because an event often keeps its name: last year's saved note must not hide
 * this year's entry. With no date on either side the name decides. Names are compared the way
 * the rest of the hub compares them (`normalizeName`), the same rule as
 * "you are already speaking here".
 */
import {
  SPEAKING_STATUSES,
  normalizeName,
  parseDateValue,
  storedSessionizeId,
  toInputDate,
} from '@/lib/speakingEvents';
import { cleanTechnologies, httpUrl, safeString } from './eventModel';
import { isDay, todayDay } from './applyModel';

/** The prefix that keeps a manual row's id apart from a Community Days id. */
export const MANUAL_ID_PREFIX = 'manual-';

const dayOrNull = (value) => {
  const day = toInputDate(value);
  return isDay(day) ? day : null;
};

/** The status stored on the row itself (any case), or '' for none or one the hub does not know. */
function storedStatus(entry) {
  const status = typeof entry?.status === 'string' ? entry.status.trim().toLowerCase() : '';
  return SPEAKING_STATUSES.includes(status) ? status : '';
}

/** One stored entry as a Future Events row. */
export function manualRow(entry) {
  const docId = entry._docId ?? entry.id;
  const day = dayOrNull(entry.date);
  const end = dayOrNull(entry.endDate);
  return {
    id: `${MANUAL_ID_PREFIX}${docId}`,
    manual: true,
    docId,
    title: entry.eventName || entry.name || 'Untitled event',
    tagline: safeString(entry.topic) || null,
    url: httpUrl(entry.eventUrl),
    website: null,
    startDate: day,
    endDate: end && day && end >= day ? end : day,
    eventType: null,
    place: safeString(entry.location) || '',
    city: null,
    region: null,
    country: null,
    costTiers: [],
    // A stored entry has no separate proposals link; its page is the title's link.
    callUrl: null,
    callCloses: dayOrNull(entry.cfpDeadline),
    cancelled: false,
    postponed: false,
    note: null,
    talkStatus: storedStatus(entry),
    changedAt: entry.updatedAt || entry.createdAt || null,
    // The version a status change names, so it never overwrites another tab's save (#2016).
    etag: entry._etag || null,
    entryNotes: safeString(entry.description) || '',
    // Shown as chips under the title (#1967), in the form's words.
    technologies: cleanTechnologies(entry.technologies),
  };
}

const yearOf = (row) => (isDay(row?.startDate) ? row.startDate.slice(0, 4) : '');

/** The years each Community Days name is shown for, listed or saved; '' is "no date". */
function feedYears(events, saved) {
  const years = new Map();
  for (const event of [...(events ?? []), ...(saved ?? []).map((note) => note.event)]) {
    const name = normalizeName(event?.title);
    if (name) years.set(name, (years.get(name) ?? new Set()).add(yearOf(event)));
  }
  return years;
}

/** Whether the directory's rows already show this entry's event. */
function isShownByFeed(row, years) {
  const shown = years.get(normalizeName(row.title));
  if (!shown) return false;
  const year = yearOf(row);
  return year === '' || shown.has('') || shown.has(year);
}

/** Whether a row's last day is before today. An undated row is never over. */
const isOver = (row, today) => Boolean(row.endDate) && row.endDate < today;

/**
 * The manual entries that belong on Future Events, as rows.
 *
 * @param {object[]} manualEntries - the hub's `rows.manualEntries`
 * @param {{ events?: object[], saved?: object[] }} feed - the Community Days answer
 * @param {Date|string} [when] - now, or today as `YYYY-MM-DD`. The tab passes
 *   the day it renders for, so its memo reruns when the day turns.
 */
export function manualOpportunities(manualEntries, { events, saved } = {}, when = new Date()) {
  const taken = feedYears(events, saved);
  const now = parseDateValue(when) ?? new Date();
  const today = todayDay(now);
  return (manualEntries ?? [])
    .filter((entry) => storedSessionizeId(entry) === null)
    .filter((entry) => storedStatus(entry) !== '')
    .map(manualRow)
    .filter((row) => !isOver(row, today))
    .filter((row) => !isShownByFeed(row, taken));
}

/**
 * The feed rows with the manual rows slotted in by start day. The feed rows
 * keep the order the server sent (soonest first); each manual row goes in
 * before the first feed row that starts later, and an undated one goes last.
 * With no manual rows the answer is the feed list itself.
 */
export function withManualRows(events, manual) {
  const feed = events ?? [];
  if (!manual || manual.length === 0) return feed;
  const sorted = [...manual].sort((a, b) =>
    (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999')
  );
  const out = [];
  let next = 0;
  for (const event of feed) {
    while (
      next < sorted.length &&
      sorted[next].startDate &&
      isDay(event.startDate) &&
      sorted[next].startDate < event.startDate
    ) {
      out.push(sorted[next]);
      next += 1;
    }
    out.push(event);
  }
  return [...out, ...sorted.slice(next)];
}
