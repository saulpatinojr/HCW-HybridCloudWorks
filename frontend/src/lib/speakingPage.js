/**
 * The rules of the public Speaking page (`/speaking`): which published rows
 * are talks a visitor may see, which list each goes in, and how a row reads.
 * No fetch and no React, so speakingPage.test.js pins every rule without a
 * page.
 *
 * WHAT IS SHOWN. The page reads the published speaking snapshot (the list the
 * admin's "Publish snapshot" writes). A row is shown only when it is ticked
 * for display, has a name and a date, and is a talk that was accepted or
 * given. A row whose stored status is `idea`, `proposed`, `declined` or
 * `not_going` is never shown, whatever its date: an idea, a proposal still waiting for an
 * answer and a declined proposal are not talks, and a proposal does not turn
 * into a talk because its date went by. A row with no status stored gets the
 * status the admin page would show for it. Then:
 *
 * - "Coming up" is an accepted talk dated today or later.
 * - "Past talks" is a talk marked delivered, or an accepted talk whose date
 *   has passed.
 *
 * A SESSION CAN HAVE ITS OWN STATUS. One event can hold several sessions,
 * and each may be answered on its own: two proposed, one accepted. A session
 * whose own status is one of those four is not listed, even
 * when its talk is shown. A session with no status of its own follows its
 * talk, so it is listed as before. A talk whose every session is hidden is
 * still shown, without sessions: the talk itself was accepted or given.
 *
 * "Today" is passed in, as `YYYY-MM-DD`, so the tests and the page built
 * ahead of time each choose their own day.
 */
import {
  derivedStatus,
  parseDateValue,
  storedSessionizeId,
  toInputDate,
} from './speakingEvents.js';
import { isIsoDate, isPastDate } from './certDates.js';
import { hoursWords, timedSpan } from './wallTime.js';

/** The key the page reads the snapshot under; the build seeds the same key. */
export const SPEAKING_SNAPSHOT_KEY = 'speaking:snapshot';

/**
 * The key the build puts its own date under (`YYYY-MM-DD`), beside the
 * snapshot. The page built ahead of time sorts talks into past and coming up
 * as of that day, and the browser's first render must sort them the same way
 * before it moves to the visitor's real date.
 */
export const SPEAKING_BUILT_ON_KEY = 'speaking:builtOn';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The address itself when it is a well-formed https address, otherwise null. */
export function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  try {
    return new URL(text).protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
}

/** A stored date as `YYYY-MM-DD`, or null when it names no real day. */
export function talkDay(value) {
  const day = toInputDate(value);
  return isIsoDate(day) ? day : null;
}

/**
 * `2026-03-12` → `12 March 2026`. Built from the parts of the text, not from
 * the browser's locale or time zone, so the page built ahead of time and the
 * page in any visitor's browser print the same words.
 */
export function formatTalkDate(day) {
  if (!isIsoDate(day)) return '';
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** "Wednesday, February 17": one language and one zone, so every browser and the build print the same. */
const LONG_DAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

const HOUR_FIELDS = ['startTime', 'endTime', 'timeZone'];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A session's own statuses that keep it off the page, whatever its talk's status is. */
const HIDDEN_SESSION_STATUSES = ['idea', 'proposed', 'declined', 'not_going'];

/**
 * Whether a session may be listed under a talk that is shown. Only its own
 * status can hide it; one with no status stored follows its talk.
 */
export function sessionIsListed(session) {
  // The exact word only, as the server stores it and as the build's own list
  // of talks reads it: a value with spaces around it is not a status.
  return !HIDDEN_SESSION_STATUSES.includes(session?.status);
}

/**
 * Does the row carry a titled session the page does not list? Such a talk's
 * own slides link is not shown either: it stands in for the sessions' links,
 * and it may be the slides of the session that is held back.
 */
export function hasHiddenSession(row) {
  if (!Array.isArray(row?.sessions)) return false;
  return row.sessions.some(
    (session) =>
      session && typeof session === 'object' && text(session.title) && !sessionIsListed(session)
  );
}

function readSessions(row) {
  if (!Array.isArray(row.sessions)) return [];
  return row.sessions
    .filter((session) => session && typeof session === 'object' && text(session.title))
    .filter(sessionIsListed)
    .map((session) => ({
      title: text(session.title),
      slidesUrl: httpsUrl(session.slidesUrl),
      videoUrl: httpsUrl(session.videoUrl),
    }));
}

/**
 * The row's own slides link, which stands in only when the row has no
 * sessions at all: none listed, and none held back.
 */
function ownSlidesUrl(row, sessions) {
  if (sessions.length > 0 || hasHiddenSession(row)) return null;
  return httpsUrl(row.presentationUrl);
}

/** The statuses that make a row a talk a visitor may see. */
const SHOWN_STATUSES = ['accepted', 'delivered'];

/** One published row as the page shows it, or null when it must not be shown. */
function readTalk(row, today) {
  if (!row || typeof row !== 'object' || row.display !== true) return null;
  const name = text(row.name);
  const day = talkDay(row.date);
  if (!name || !day) return null;
  // A row with no status stored gets the one the admin page would show.
  const status = derivedStatus(row, {
    sessionizeBacked: storedSessionizeId(row) !== null,
    now: parseDateValue(today),
  });
  if (!SHOWN_STATUSES.includes(status)) return null;
  const sessions = readSessions(row);
  const hours = pick(row, HOUR_FIELDS);
  return {
    id: String(row.id ?? `${name}-${day}`),
    name,
    day,
    dateLabel: formatTalkDate(day),
    dayLabel: LONG_DAY.format(new Date(`${day}T00:00:00.000Z`)),
    hoursLabel: hoursWords(hours),
    // The instants, for a calendar file and a search engine; null with no start.
    span: timedSpan({ ...hours, day }),
    location: text(row.location),
    eventUrl: httpsUrl(row.eventUrl),
    isPast: status === 'delivered' || isPastDate(day, today),
    sessions,
    slidesUrl: ownSlidesUrl(row, sessions),
  };
}

/** By day, then by start; a talk with no time yet comes first on its day. */
const soonestFirst = (a, b) =>
  a.day.localeCompare(b.day) || (a.span?.start || '').localeCompare(b.span?.start || '');

const rowsOf = (items) => (Array.isArray(items) ? items : []);

/**
 * The two lists the page shows, from the snapshot's rows.
 *
 * @param {unknown} items the snapshot's `items`
 * @param {string} today `YYYY-MM-DD`
 * @returns {{ upcoming: object[], past: object[] }} coming up soonest first, past newest first
 */
export function speakingLists(items, today) {
  const talks = rowsOf(items)
    .map((row) => readTalk(row, today))
    .filter(Boolean);
  const past = talks.filter((talk) => talk.isPast).sort((a, b) => b.day.localeCompare(a.day));
  const upcoming = talks.filter((talk) => !talk.isPast).sort(soonestFirst);
  return { upcoming, past };
}

/** The fields of a row that `readTalk` reads; nothing else is kept. */
const ROW_FIELDS = [
  'id',
  'name',
  'date',
  ...HOUR_FIELDS,
  'location',
  'eventUrl',
  'presentationUrl',
  'status',
  'display',
  'eventId',
  'sessionizeId',
  'sessionize_id',
];
// `status` stays on a session so the browser applies the same rule to the
// copy of the list the build writes into the page.
const SESSION_FIELDS = ['title', 'slidesUrl', 'videoUrl', 'status'];

function pick(source, fields) {
  const out = {};
  for (const field of fields) {
    if (source[field] !== undefined) out[field] = source[field];
  }
  return out;
}

/** A row cut down to what the page reads (a description, an abstract and the like are left out). */
function rowAsShown(row) {
  const out = pick(row, ROW_FIELDS);
  if (Array.isArray(row.sessions)) {
    out.sessions = row.sessions
      .filter((session) => session && typeof session === 'object')
      // A session the page does not list is left out, so its title is not in the page's source.
      .filter(sessionIsListed)
      .map((session) => pick(session, SESSION_FIELDS));
  }
  // With a session held back, the row's own slides link goes too, so the
  // page built from this copy cannot fall back to it either.
  if (hasHiddenSession(row)) delete out.presentationUrl;
  return out;
}

/**
 * The snapshot's rows that the page shows on `today`, each cut down to the
 * fields the page reads. The build keeps only these in the copy of the list
 * it writes into the page, so neither a row the page does not show (a
 * proposal, an idea, a hidden row, a session that was not accepted) nor a
 * field it does not show (a description, a session's abstract) is in the
 * page's source.
 */
export function shownRows(items, today) {
  return rowsOf(items)
    .filter((row) => readTalk(row, today) !== null)
    .map(rowAsShown);
}

/** The day a snapshot was published, as `YYYY-MM-DD`, or undefined. */
export function snapshotDay(doc) {
  const stamp = doc?.publishedAt || doc?.generatedAt;
  const day = typeof stamp === 'string' ? stamp.slice(0, 10) : '';
  return isIsoDate(day) ? day : undefined;
}

/**
 * Whether a read gave a real snapshot. The loader answers an empty list with
 * no stamp when both of its sources failed, and that is "could not be
 * loaded", not "no talks yet".
 */
export function snapshotWasRead(doc) {
  if (!doc || !Array.isArray(doc.items)) return false;
  return doc.items.length > 0 || Boolean(doc.publishedAt || doc.generatedAt);
}

/** "1 talk", "18 talks". */
export function talkCountLabel(count) {
  return count === 1 ? '1 talk' : `${count} talks`;
}

const SITE = 'https://hybridcloudworks.com';

/**
 * The structured data a search engine reads: the person, and each shown talk
 * as an event they perform in. `<` is escaped so no text can close the script
 * tag that holds it.
 */
export function speakingJsonLd({ name, role, talks }) {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    url: `${SITE}/about`,
    jobTitle: role,
    performerIn: talks.map((talk) => ({
      '@type': 'Event',
      name: talk.name,
      startDate: talk.span?.start || talk.day,
      endDate: talk.span?.end,
      location: talk.location ? { '@type': 'Place', name: talk.location } : undefined,
      url: talk.eventUrl || undefined,
    })),
  }).replace(/</g, '\\u003c');
}
