/**
 * The Speaking page's talks, for the content manifest.
 *
 * WHY THIS IS HERE. The public Speaking page (`/speaking`) is built ahead of
 * time, and it can have its talks in the HTML only when the build is handed
 * the list. The deploy cannot fetch the list itself: the public host turns a
 * GitHub runner away (HTTP 403, issue #175). This workflow already reaches
 * the app another way (see content-manifest-fetch.mjs), so it reads the
 * published list of talks in the same visit and writes it into the manifest,
 * which is how the articles reach the build too.
 *
 * WHAT IS WRITTEN. The manifest is a file in a public repository, kept in
 * its history for good. So a row is written only when the page would show
 * it on the day of the run, by the page's own rule
 * (frontend/src/lib/speakingPage.js, `readTalk`):
 *
 *   - it is ticked for display, and has a name and a date;
 *   - its stored status is accepted or delivered; or it has no status and
 *     either came from the conference schedule feed (it has that feed's id)
 *     or its date is on or before the day of the run. A manual row with no
 *     status and a date still ahead is an idea to the page, and is left out
 *     until its date has passed, when the next daily run picks it up.
 *
 * Only the fields the page reads are written, and only when the value is
 * plain text, a number or true/false: an object stored in a field by an
 * older version is never copied. A session is written with its title and
 * its two links. A session can also carry a status of its own (a field the
 * server is gaining): one that is an idea, proposed, declined or not going is left out,
 * and any other status is written so the page can apply the same rule.
 *
 * The build runs the list through the page's rule again, with the day of
 * the build, before anything reaches the page.
 *
 * Never fails the manifest: a list that cannot be read is logged, and the
 * caller keeps the talks the manifest already had.
 */

/** The key the Speaking page reads its list under (frontend/src/lib/speakingPage.js). */
export const SPEAKING_KEY = 'speaking:snapshot';

const SHOWN_STATUSES = new Set(['accepted', 'delivered']);
const HIDDEN_SESSION_STATUSES = new Set(['idea', 'proposed', 'declined', 'not_going']);
const KNOWN_STATUSES = new Set([...SHOWN_STATUSES, ...HIDDEN_SESSION_STATUSES]);

/** The fields of a row the page reads; nothing else is written. */
const ROW_FIELDS = [
  'id',
  'name',
  'date',
  'location',
  'eventUrl',
  'presentationUrl',
  'status',
  'display',
  'eventId',
  'sessionizeId',
];
const SESSION_FIELDS = ['title', 'slidesUrl', 'videoUrl', 'status'];

/** Longer than any field the page shows; a longer value is not the field it claims to be. */
const LONGEST_TEXT = 2000;

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasText = (value) => typeof value === 'string' && value.trim() !== '';

/** True for a value that may be written: short text, a real number, or true/false. */
function isPlain(value) {
  if (typeof value === 'string') return value.length <= LONGEST_TEXT;
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'boolean';
}

function pick(source, fields) {
  const out = {};
  for (const field of fields) {
    if (isPlain(source[field])) out[field] = source[field];
  }
  return out;
}

/**
 * The first ten characters of a stored date when they name a real calendar
 * day, else ''. `2026-02-30` has the right shape and is no day: the page
 * refuses it (`isIsoDate`), so it is refused here too.
 */
function dayOf(value) {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const real = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === day ? day : '';
}

/**
 * Did the row come from the conference schedule feed? The page's own test
 * (`storedSessionizeId` in frontend/src/lib/speakingEvents.js): the first of
 * the two ids that is set must be a number.
 */
function hasScheduleId(row) {
  const id = row.eventId ?? row.sessionizeId;
  if (!isPlain(id) || id === '' || typeof id === 'boolean') return false;
  return Number.isFinite(Number(id));
}

/** Would the page show this row on `today`? The page's rule, restated for stored values only. */
function isShown(row, today) {
  if (row.status === undefined || row.status === null || row.status === '') {
    return hasScheduleId(row) || dayOf(row.date) <= today;
  }
  return SHOWN_STATUSES.has(row.status);
}

/** True for a row that may go into the manifest. */
function keepsRow(row, today) {
  if (!isRecord(row) || row.display !== true) return false;
  return hasText(row.name) && dayOf(row.date) !== '' && isShown(row, today);
}

/** A session's status as written: a known one, or none. */
function sessionAsWritten(session) {
  const out = pick(session, SESSION_FIELDS);
  if (!KNOWN_STATUSES.has(out.status)) delete out.status;
  return out;
}

function sessionsOf(row) {
  if (!Array.isArray(row.sessions)) return undefined;
  return row.sessions
    .filter((session) => isRecord(session) && hasText(session.title))
    .filter((session) => !HIDDEN_SESSION_STATUSES.has(session.status))
    .map(sessionAsWritten);
}

/**
 * The manifest's entry for the Speaking page, or null when the snapshot is
 * not usable (missing, or without a list of items).
 *
 * The entry's date is the day the list was published, not the full time:
 * the page reads only the day, and the server stamps the list again each
 * time anything is published, so the full time would change the manifest
 * (and redeploy the site) when no talk had changed.
 *
 * @param {unknown} snapshot the published snapshot, `{ items, generatedAt }`
 * @param {string} today the day of the run, `YYYY-MM-DD`
 */
export function speakingSeed(snapshot, today) {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.items)) return null;
  const items = snapshot.items
    .filter((row) => keepsRow(row, today))
    .map((row) => {
      const out = pick(row, ROW_FIELDS);
      const sessions = sessionsOf(row);
      if (sessions) out.sessions = sessions;
      return out;
    });
  const day = [snapshot.publishedAt, snapshot.generatedAt].map(dayOf).find(Boolean);
  return day ? { items, publishedAt: day } : { items };
}

/**
 * Read the published list of talks from the app, or null when it cannot be
 * read. A failure is said in the log and never thrown: the manifest's
 * articles must not wait on the talks.
 *
 * @param {string} origin the Function App origin, as content-manifest-fetch.mjs uses
 * @param {{ fetchImpl?: typeof fetch, log?: (line: string) => void }} [options]
 */
export async function fetchSpeakingSnapshot(origin, { fetchImpl = fetch, log = console.warn } = {}) {
  const url = `${String(origin).replace(/\/+$/, '')}/api/public/snapshots/speakerevents`;
  try {
    // Bounded for the same reason as the manifest read: the workflow's
    // window on the origin closes only when this step ends.
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      log(`[content-manifest] talks not read: ${url} answered ${response.status}; the talks already in the manifest are kept`);
      return null;
    }
    const body = await response.json();
    // A good status with no list of talks in it is not a read: answering it
    // as one would write a manifest without talks.
    if (!isRecord(body?.snapshot) || !Array.isArray(body.snapshot.items)) {
      log('[content-manifest] talks not read: the answer held no list of talks; the talks already in the manifest are kept');
      return null;
    }
    return body.snapshot;
  } catch (error) {
    const why = error?.name === 'TimeoutError' ? 'no answer within 30s' : 'the request failed';
    log(`[content-manifest] talks not read: ${why}; the talks already in the manifest are kept`);
    return null;
  }
}

/**
 * The talks entry of a manifest already on disk, for a run that could not
 * read the list: dropping the talks would change the manifest, open a pull
 * request and redeploy the site without them, for one failed request.
 *
 * @param {string|null} previousText the committed manifest's text, or null
 */
export function previousSpeakingEntry(previousText) {
  if (typeof previousText !== 'string') return null;
  try {
    const entry = JSON.parse(previousText)?.data?.[SPEAKING_KEY];
    return isRecord(entry) && Array.isArray(entry.items) ? entry : null;
  } catch {
    return null;
  }
}
