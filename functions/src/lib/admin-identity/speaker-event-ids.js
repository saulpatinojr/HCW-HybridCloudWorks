/**
 * speaker-event-ids.js: a talk's Sessionize ids. Split out of
 * speaker-event-rules.js so that file stays small.
 */
const SPEAKER_EVENT_ID_MAX_CHARS = 100;

/**
 * `eventId` and `sessionizeId`: the Sessionize event's id. The form sends a
 * number; an older record may hold it as text. Either is kept, or null.
 * Empty text, or text of spaces, is read as null ("none"), as an empty box
 * is for every other field (#2016).
 */
export function cleanSpeakerEventIds(out) {
  for (const key of ['eventId', 'sessionizeId']) {
    if (!Object.hasOwn(out, key) || out[key] === null) continue;
    const value = out[key];
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    const trimmed = typeof value === 'string' ? value.trim() : null;
    if (trimmed === '') {
      out[key] = null;
      continue;
    }
    if (!trimmed || trimmed.length > SPEAKER_EVENT_ID_MAX_CHARS) {
      return `${key} must be a number or a short piece of text`;
    }
    out[key] = trimmed;
  }
  return null;
}
