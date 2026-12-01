/**
 * speaker-event-sync.js: what a sync from the outside speaker service may
 * fill on a stored talk. Split out of speaker-event-rules.js, which
 * re-exports the public names, so callers and tests are unchanged.
 */

/**
 * The fields a sync from the speaker-profile service owns (#1966). On a talk
 * that is already stored, a sync fills only these, and only where they are
 * empty; every other field (audience, attendance, links, technologies,
 * status, whether it is shown) is the owner's and a sync never writes it.
 */
export const SPEAKER_EVENT_SYNC_FIELDS = Object.freeze([
  'eventId',
  'sessionizeId',
  'eventName',
  'name',
  'date',
  'location',
  'eventUrl',
]);

const isEmptyField = (value) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * What a sync may write on a talk that is already stored: each field the
 * service owns that is empty on the stored talk and has a value in what the
 * sync sent. An empty object means there is nothing to fill.
 */
export function syncFillFor(stored, sent) {
  const fill = {};
  for (const key of SPEAKER_EVENT_SYNC_FIELDS) {
    if (isEmptyField(stored[key]) && !isEmptyField(sent[key])) fill[key] = sent[key];
  }
  return fill;
}
