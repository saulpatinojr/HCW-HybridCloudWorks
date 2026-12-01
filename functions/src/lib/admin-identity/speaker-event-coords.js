/**
 * speaker-event-coords.js: what a talk's `location_coords` may hold. It is
 * where the public widget puts a talk on its map, and the field is published
 * as it is stored, so only a value the widget can turn into a point is kept.
 * Split out of speaker-event-rules.js, which re-exports the public name.
 */

/** The longest "lat, lng" text `location_coords` keeps. */
const SPEAKER_EVENT_COORDS_MAX_CHARS = 100;

/**
 * The pairs of names a coordinates object may use. They are the pairs the
 * public widget reads (COORD_KEYS in
 * frontend/src/components/widgets/sessionizeEvents.js). The field is
 * published, so its names are held to this list: a name the sender made up
 * would otherwise be stored and published as it was sent.
 */
export const SPEAKER_EVENT_COORD_KEYS = Object.freeze([
  Object.freeze(['lat', 'lng']),
  Object.freeze(['latitude', 'longitude']),
  Object.freeze(['_lat', '_long']),
]);

const isFiniteNumber = (n) => typeof n === 'number' && Number.isFinite(n);

/** Whether `value` holds a number under each of the two names, and nothing else. */
function holdsPair(value, [lat, lng]) {
  if (Object.keys(value).length !== 2) return false;
  if (!Object.hasOwn(value, lat) || !Object.hasOwn(value, lng)) return false;
  return isFiniteNumber(value[lat]) && isFiniteNumber(value[lng]);
}

/** An object of exactly two numbers, under one of the known pairs of names. */
function isCoordsObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return SPEAKER_EVENT_COORD_KEYS.some((pair) => holdsPair(value, pair));
}

/**
 * Two plain numbers with one comma between them: "41.88, -87.63". The same
 * shape the public widget recognises as a pair (COORD_PAIR in
 * sessionizeEvents.js), so text that passes here is text the widget can put
 * on the map. Words, one number, three numbers and an empty part all fail.
 */
const COORDS_TEXT = /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/;

/** "lat, lng" text the widget can read, no longer than the limit. */
function isCoordsText(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length <= SPEAKER_EVENT_COORDS_MAX_CHARS && COORDS_TEXT.test(trimmed);
}

/**
 * `location_coords`: the form does not send it; when something does, it is
 * "lat, lng" text of two numbers, an object of two numbers under a known pair
 * of names (SPEAKER_EVENT_COORD_KEYS), or null. Cleans `out` in place and
 * answers an error sentence, or null.
 */
export function cleanSpeakerEventCoords(out) {
  const value = out.location_coords;
  if (!Object.hasOwn(out, 'location_coords') || value === null) return null;
  if (isCoordsObject(value)) return null;
  if (isCoordsText(value)) {
    out.location_coords = value.trim();
    return null;
  }
  return 'location_coords must be "lat, lng" text or an object of numbers';
}
