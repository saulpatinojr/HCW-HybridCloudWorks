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
 * its history for good. So only rows a visitor may see are kept, and only
 * the fields the page reads:
 *
 *   - a row must be ticked for display, and have a name and a date;
 *   - a row whose stored status is idea, proposed or declined is left out,
 *     and so is a session with one of those statuses;
 *   - a row with no status stored is kept: whether it shows depends on
 *     today's date, which the build decides with the page's own rule
 *     (`shownRows` in frontend/src/lib/speakingPage.js).
 *
 * Never fails the manifest: with no usable list the manifest is written
 * without talks, and the page is built in its loading state as before.
 */

/** The key the Speaking page reads its list under (frontend/src/lib/speakingPage.js). */
export const SPEAKING_KEY = 'speaking:snapshot';

/** A status that means "not a talk a visitor may see". No status at all is not one of them. */
const NOT_SHOWN = new Set(['idea', 'proposed', 'declined']);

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

function pick(source, fields) {
  const out = {};
  for (const field of fields) {
    if (source[field] !== undefined && source[field] !== null) out[field] = source[field];
  }
  return out;
}

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasText = (value) => typeof value === 'string' && value.trim() !== '';
const mayBeShown = (row) => !NOT_SHOWN.has(row.status);

function sessionsOf(row) {
  if (!Array.isArray(row.sessions)) return undefined;
  return row.sessions
    .filter((session) => isRecord(session) && hasText(session.title) && mayBeShown(session))
    .map((session) => pick(session, SESSION_FIELDS));
}

/** True for a row that may go into the manifest. */
function keepsRow(row) {
  return (
    isRecord(row) && row.display === true && hasText(row.name) && Boolean(row.date) && mayBeShown(row)
  );
}

/**
 * The manifest's entry for the Speaking page, or null when the snapshot is
 * not usable (missing, or without a list of items).
 *
 * @param {unknown} snapshot the published snapshot, `{ items, generatedAt }`
 */
export function speakingSeed(snapshot) {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.items)) return null;
  const items = snapshot.items.filter(keepsRow).map((row) => {
    const out = pick(row, ROW_FIELDS);
    const sessions = sessionsOf(row);
    if (sessions) out.sessions = sessions;
    return out;
  });
  const stamp = [snapshot.publishedAt, snapshot.generatedAt].find(hasText);
  return stamp ? { items, publishedAt: stamp } : { items };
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
      log(`[content-manifest] talks not read: ${url} answered ${response.status}; the manifest is written without them`);
      return null;
    }
    const body = await response.json();
    return isRecord(body?.snapshot) ? body.snapshot : null;
  } catch (error) {
    const why = error?.name === 'TimeoutError' ? 'no answer within 30s' : 'the request failed';
    log(`[content-manifest] talks not read: ${why}; the manifest is written without them`);
    return null;
  }
}
