/**
 * The owner's own speaking ideas, as rows of the "Future Events" tab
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
 * WHICH ENTRIES. Only those saved with the status Idea: an event worth
 * proposing to, nothing sent yet. The check reads the status stored on the
 * row itself (the hub passes stored rows through unchanged), never the
 * hub's derived default, which calls a row with no status an Idea. A row
 * with no status is never listed: it may be a Sessionize talk that was
 * paired by name, with no id, and while Sessionize cannot be reached it
 * lands among the manual entries. "Add an event" saves the status Idea, so
 * a new idea is listed. That is the same question the Community
 * Days rows answer. A Proposed entry is left out on purpose: a proposal has
 * been sent, so it is already one of the owner's own talks (applyModel's
 * `ownTalks`), and the clash rule counts it there. Listing it here as well
 * would show it twice and let it clash with itself.
 *
 * NOT A SESSIONIZE RECORD. The hub's `manualEntries` are the stored rows
 * no live Sessionize event matched, and while Sessionize cannot be reached
 * that is every stored row, Sessionize overrides included. A row that
 * carries a Sessionize id is one of the owner's Sessionize talks, not an
 * idea: with no status of its own the Idea rule would wrongly call it one,
 * and its Edit would open the manual-entry form, whose save rewrites the
 * record's name and date. So it is never listed here.
 *
 * STILL TO COME. An entry whose last day has passed is left out even when
 * its status still says Idea: this tab is for events still worth applying
 * to. An entry with no date stays listed (the owner has not set one yet).
 *
 * NO DOUBLES. An entry with the same name as a Community Days event (listed,
 * or saved and no longer listed) is left out: the directory's row already
 * shows that event, with its notes and estimate. Names are compared the way
 * the rest of the hub compares them (`normalizeName`), the same rule as
 * "you are already speaking here". An entry the owner said is a different
 * event (`notDuplicateOf`) is listed whatever it is called.
 *
 * MERGED ENTRIES. An entry the owner merged with a directory event names it
 * (`mergedFrom`, eventDuplicates.js). The tab then leaves the directory's row
 * out and lists the entry, whatever the two are called; `mergedWith` on the
 * row is the directory's copy while the tab still has it, for the facts only
 * the directory knows: its link to apply, a cancellation, the last day.
 */
import {
  normalizeName,
  parseDateValue,
  storedSessionizeId,
  toInputDate,
} from '@/lib/speakingEvents';
import { cleanTechnologies, httpUrl, safeString } from './eventModel';
import { isDay, todayDay } from './applyModel';
import { DIRECTORY, directoryEvents, mergedDirectoryIds } from './eventDuplicates';

/** The prefix that keeps a manual row's id apart from a Community Days id. */
export const MANUAL_ID_PREFIX = 'manual-';

const dayOrNull = (value) => {
  const day = toInputDate(value);
  return isDay(day) ? day : null;
};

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
    entryNotes: safeString(entry.description) || '',
    // Shown as chips under the title (#1967), in the form's words.
    technologies: cleanTechnologies(entry.technologies),
  };
}

/** A row with what only the directory knows about the event it was merged with. */
function withDirectory(row, refs, byId) {
  if (refs.length === 0) return row;
  const mergedWith = refs.map((ref) => ({ ref, event: byId.get(ref.id) ?? null }));
  const events = mergedWith.map(({ event }) => event).filter(Boolean);
  const sameStart = events.find((event) => event.startDate && event.startDate === row.startDate);
  return {
    ...row,
    mergedWith,
    // A stored entry holds one day; the directory knows the last one too.
    endDate: sameStart?.endDate > row.endDate ? sameStart.endDate : row.endDate,
    cancelled: events.some((event) => event.cancelled === true),
    postponed: events.some((event) => event.postponed === true),
  };
}

/** The directory's lists without the events a stored talk stands for. */
export function withoutMerged({ events, saved }, storedTalks) {
  const merged = mergedDirectoryIds(storedTalks);
  if (merged.size === 0) return { events, saved };
  return {
    events: events.filter((event) => !merged.has(event.id)),
    saved: saved.filter((note) => !merged.has(note.eventId)),
  };
}

/** The names the Community Days rows already show, listed or saved. */
function feedNames(events, saved) {
  const names = new Set();
  for (const event of events ?? []) names.add(normalizeName(event.title));
  for (const note of saved ?? []) names.add(normalizeName(note.event?.title));
  names.delete('');
  return names;
}

/** Whether the stored row itself says Idea (any case). No status is not Idea here. */
const savedAsIdea = (entry) =>
  typeof entry?.status === 'string' && entry.status.trim().toLowerCase() === 'idea';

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
  // A merged entry is the row to show, so the directory's copy takes no name.
  const rest = withoutMerged({ events: events ?? [], saved: saved ?? [] }, manualEntries);
  const taken = feedNames(rest.events, rest.saved);
  const byId = new Map(directoryEvents(events, saved).map((event) => [event.id, event]));
  const saidDifferent = (entry) =>
    Array.isArray(entry.notDuplicateOf) &&
    entry.notDuplicateOf.some((key) => String(key).startsWith(`${DIRECTORY}:`));
  const refsOf = (entry) =>
    (Array.isArray(entry.mergedFrom) ? entry.mergedFrom : []).filter(
      (ref) => ref?.source === DIRECTORY
    );
  const now = parseDateValue(when) ?? new Date();
  const today = todayDay(now);
  return (manualEntries ?? [])
    .filter((entry) => storedSessionizeId(entry) === null)
    .filter(savedAsIdea)
    .filter(
      (entry) =>
        refsOf(entry).length > 0 ||
        saidDifferent(entry) ||
        !taken.has(normalizeName(manualRow(entry).title))
    )
    .map((entry) => withDirectory(manualRow(entry), refsOf(entry), byId))
    .filter((row) => !isOver(row, today));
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
