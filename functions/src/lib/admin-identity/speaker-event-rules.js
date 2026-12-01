/**
 * speaker-event-rules.js — what `upsertSpeakerEvent` accepts (ADR 0033 §4).
 * Pure: the handlers are in ./speaker-events.js, and admin-identity.js
 * re-exports the public names so callers and tests are unchanged.
 */
import { STORED_PROVIDER_VALUES, normalizeProviderName } from '../cms/content-update-validation.js';

/** The UTC calendar day of a Date, or null for an invalid one. */
const utcDay = (date) => (Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10));

/**
 * A date string's calendar day. A leading `YYYY-MM-DD` is kept as written
 * (an invalid day such as 02-30 is refused rather than rolled forward);
 * anything else is whatever `Date` makes of it.
 */
function dateOfString(value) {
  const head = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(head)) return new Date(value);
  const [y, m, d] = head.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return utcDay(probe) === head ? probe : new Date(NaN);
}

/** A Firestore-shaped `{ seconds, nanoseconds }` (or `_seconds`) as a Date. */
function dateOfTimestamp(value) {
  const seconds = value.seconds ?? value._seconds;
  const nanos = value.nanoseconds ?? value._nanoseconds ?? 0;
  return new Date(seconds * 1000 + Math.floor(nanos / 1e6));
}

const hasSeconds = (value) => typeof (value.seconds ?? value._seconds) === 'number';

/** The date shapes accepted, each with the parser that turns it into a Date. */
const SPEAKER_DATE_SHAPES = [
  { accepts: (value) => typeof value === 'string', parse: dateOfString },
  { accepts: (value) => value instanceof Date, parse: (value) => value },
  { accepts: (value) => typeof value === 'number', parse: (value) => new Date(value) },
  { accepts: (value) => typeof value === 'object' && hasSeconds(value), parse: dateOfTimestamp },
];

/**
 * A speaker event's calendar date as plain `YYYY-MM-DD` (ADR 0033 §4).
 *
 * Until 2026-10-03 this produced a UTC-midnight ISO timestamp, which the
 * admin and the public widget then read in local time — a day early west of
 * Greenwich. An event date is a calendar day, so the day is what is stored:
 * the leading day of a string is kept as written, and a Date, epoch or
 * Firestore-shaped `{ seconds }` takes its UTC day. Null for nothing usable.
 */
export function normalizeSpeakerEventDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const shape = SPEAKER_DATE_SHAPES.find((candidate) => candidate.accepts(value));
  return shape ? utcDay(shape.parse(value)) : null;
}

export const SPEAKER_EVENT_STATUSES = Object.freeze([
  'idea',
  'proposed',
  'accepted',
  'declined',
  'delivered',
]);

/**
 * The fields `upsertSpeakerEvent` accepts (ADR 0033 §4). Positive, like the
 * snapshot sanitizer's list: the write side had no allowlist, so anything an
 * editor's client sent was stored, and the sanitizer was the only thing
 * between it and the public snapshot. `images[]` is absent on purpose — the
 * image-mirror trigger writes it from the server, never a client.
 */
export const SPEAKER_EVENT_FIELDS = Object.freeze([
  'eventId',
  'sessionizeId',
  'eventName',
  'name',
  'date',
  'location',
  'location_coords',
  'eventUrl',
  'presentationUrl',
  'eventImageUrl',
  'description',
  'display',
  'status',
  'cfpDeadline',
  'sessions',
  'audience',
  'topic',
  'technologies',
  'evidence',
  'feedback',
  'attendance',
]);

const SPEAKER_EVENT_FIELD_SET = new Set(SPEAKER_EVENT_FIELDS);
const SPEAKER_EVENT_DATE_FIELDS = ['date', 'cfpDeadline'];

const isHttpUrl = (value) => typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim());
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function cleanSessions(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      title: text(s.title, 300),
      abstract: text(s.abstract, 8000),
      slidesUrl: isHttpUrl(s.slidesUrl) ? s.slidesUrl.trim() : null,
      videoUrl: isHttpUrl(s.videoUrl) ? s.videoUrl.trim() : null,
    }))
    .filter((s) => s.title)
    .slice(0, 50);
}

function cleanEvidence(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e) => e && typeof e === 'object' && isHttpUrl(e.url))
    .map((e) => ({ label: text(e.label, 200) || e.url.trim(), url: e.url.trim() }))
    .slice(0, 50);
}

/**
 * The body of `upsertSpeakerEvent` with every key checked: unknown keys are a
 * refusal (`error`), a key whose value is `undefined` is left out, text
 * fields must be text within their limit (SPEAKER_EVENT_TEXT_LIMITS), dates
 * become calendar days, URLs must be http(s), the status must be one of
 * SPEAKER_EVENT_STATUSES, each technology must be on
 * the provider list, and the structured lists are reduced to their declared
 * shape. Returns `{ value }` or `{ error }`.
 */
export function validateSpeakerEventData(data) {
  const unknown = Object.keys(data).filter(
    (key) => key !== 'id' && !SPEAKER_EVENT_FIELD_SET.has(key)
  );
  if (unknown.length) return { error: `Unknown speaker event field(s): ${unknown.join(', ')}` };
  // A key whose value is `undefined` is left out, whatever the field: the
  // store reads `undefined` in an update as "delete this field", and a save
  // built from input never carries one. No request can send one (JSON has no
  // `undefined`); this is for code that calls the function directly.
  const out = Object.fromEntries(
    Object.entries(data).filter(([key, value]) => key !== 'id' && value !== undefined)
  );
  for (const step of SPEAKER_EVENT_STEPS) {
    const error = step(out);
    if (error) return { error };
  }
  return { value: out };
}

const SPEAKER_EVENT_URL_FIELDS = ['eventUrl', 'presentationUrl', 'eventImageUrl'];
const isBlank = (value) => value === undefined || value === null || value === '';

/** The longest web address a URL field keeps. */
export const SPEAKER_EVENT_URL_MAX_CHARS = 2048;

/**
 * The plain text fields and the most characters each keeps once trimmed. The
 * limits are well above what the talk form is used for (a name, a place, a
 * paragraph or two), so they stop a runaway value, not a real one.
 */
export const SPEAKER_EVENT_TEXT_LIMITS = Object.freeze({
  eventName: 300,
  name: 300,
  location: 500,
  description: 10000,
  audience: 500,
  topic: 500,
  feedback: 10000,
});

/**
 * Each text field is text or null: text is trimmed and held to its limit,
 * null is kept (the form sends null for an empty box). Anything else, an
 * object, a number or a list, is refused. The sentence names the field and
 * never repeats what was sent.
 */
function cleanSpeakerEventText(out) {
  for (const [key, max] of Object.entries(SPEAKER_EVENT_TEXT_LIMITS)) {
    if (!Object.hasOwn(out, key) || out[key] === null) continue;
    if (typeof out[key] !== 'string') return `${key} must be text`;
    const trimmed = out[key].trim();
    if (trimmed.length > max) return `${key} takes at most ${max} characters`;
    out[key] = trimmed;
  }
  return null;
}

/** The longest Sessionize id kept when it arrives as text. */
const SPEAKER_EVENT_ID_MAX_CHARS = 100;

/**
 * `eventId` and `sessionizeId`: the Sessionize event's id. The form sends a
 * number; an older record may hold it as text. Either is kept, or null.
 */
function cleanSpeakerEventIds(out) {
  for (const key of ['eventId', 'sessionizeId']) {
    if (!Object.hasOwn(out, key) || out[key] === null) continue;
    const value = out[key];
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed.length > SPEAKER_EVENT_ID_MAX_CHARS) {
      return `${key} must be a number or a short piece of text`;
    }
    out[key] = trimmed;
  }
  return null;
}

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

/** An object of exactly two numbers, under one of the known pairs of names. */
function isCoordsObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const names = Object.keys(value);
  return SPEAKER_EVENT_COORD_KEYS.some(
    ([lat, lng]) =>
      names.length === 2 &&
      Object.hasOwn(value, lat) &&
      Object.hasOwn(value, lng) &&
      isFiniteNumber(value[lat]) &&
      isFiniteNumber(value[lng])
  );
}

/**
 * `location_coords`: where the public widget puts a talk on its map. The form
 * does not send it; when something does, it is "lat, lng" text, an object of
 * two numbers under a known pair of names (SPEAKER_EVENT_COORD_KEYS), or null.
 */
function cleanSpeakerEventCoords(out) {
  const value = out.location_coords;
  if (!Object.hasOwn(out, 'location_coords') || value === null || isCoordsObject(value)) return null;
  if (typeof value === 'string' && value.trim().length <= SPEAKER_EVENT_COORDS_MAX_CHARS) {
    out.location_coords = value.trim();
    return null;
  }
  return 'location_coords must be "lat, lng" text or an object of numbers';
}

/** Each step cleans `out` in place and answers an error sentence, or null. */
function cleanSpeakerEventDates(out) {
  for (const key of SPEAKER_EVENT_DATE_FIELDS) {
    if (Object.hasOwn(out, key)) out[key] = normalizeSpeakerEventDate(out[key]);
  }
  return null;
}

function cleanSpeakerEventUrls(out) {
  for (const key of SPEAKER_EVENT_URL_FIELDS) {
    if (isBlank(out[key])) continue;
    if (!isHttpUrl(out[key])) return `${key} must be an http(s) URL`;
    out[key] = out[key].trim();
    if (out[key].length > SPEAKER_EVENT_URL_MAX_CHARS) {
      return `${key} takes at most ${SPEAKER_EVENT_URL_MAX_CHARS} characters`;
    }
  }
  return null;
}

function checkSpeakerEventStatus(out) {
  const unset = out.status === undefined || out.status === null;
  if (unset || SPEAKER_EVENT_STATUSES.includes(out.status)) return null;
  return `status must be one of ${SPEAKER_EVENT_STATUSES.join(', ')}`;
}

function cleanSpeakerEventShapes(out) {
  if ('sessions' in out) out.sessions = cleanSessions(out.sessions);
  if ('evidence' in out) out.evidence = cleanEvidence(out.evidence);
  if ('attendance' in out) out.attendance = cleanAttendance(out.attendance);
  if ('display' in out) out.display = out.display === true;
  return null;
}

/** A whole count of people, or null for nothing usable. */
function cleanAttendance(value) {
  const n = Number(value);
  if (value === null || value === '' || !Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}

/**
 * The most entries one save may send in `technologies`, repeats included. A
 * talk cannot keep more than the provider list holds, because repeats are
 * dropped; this only stops a very long list before it is read.
 */
export const SPEAKER_EVENT_TECHNOLOGIES_MAX = 20;

/**
 * The longest text one entry of `technologies` may be. Every name on the
 * provider list is far shorter; a longer entry is refused before it is read.
 */
export const SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS = 40;

/**
 * One entry as the provider list stores it ('aws' becomes 'Aws'), or '' when
 * it is not on the list: not text, too long, or a name the list does not hold.
 */
const storedTechnology = (entry) =>
  typeof entry === 'string' && entry.length <= SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS
    ? normalizeProviderName(entry)
    : '';

/** The list sent, checked: `{ value }` with each technology once, in the order sent, or `{ error }`. */
function checkTechnologies(sent) {
  if (!Array.isArray(sent)) return { error: 'technologies must be a list' };
  if (sent.length > SPEAKER_EVENT_TECHNOLOGIES_MAX) {
    return { error: `technologies takes at most ${SPEAKER_EVENT_TECHNOLOGIES_MAX} entries` };
  }
  // Array.from, not `map`: `map` skips a gap in a list (`[ , 'Azure']`) and
  // would leave the gap in what is stored. Array.from reads a gap as an
  // entry that is not text, so the list is refused.
  const stored = Array.from(sent, storedTechnology);
  if (stored.includes('')) {
    const allowed = Object.values(STORED_PROVIDER_VALUES).join(', ');
    return { error: `technologies must each be one of: ${allowed}` };
  }
  return { value: [...new Set(stored)] };
}

/**
 * `technologies`: the technologies a talk is about, each one from the site's
 * provider list. It is the same list a live piece's `cloudProvider` is chosen
 * from (normalizeProviderName, cms/content-update-validation.js), so a talk
 * and a piece name a technology the same way. A save that does not send the
 * field adds nothing here, so a merge (the default) leaves the stored list
 * alone; a whole replace (`merge: false`) replaces the record, this field
 * included. A sync (`fromSync`) never writes it on a stored talk. null
 * clears it.
 *
 * A key that is there with the value `undefined` was already taken out by
 * validateSpeakerEventData, as for every field, and so counts as not sent.
 */
function cleanSpeakerEventTechnologies(out) {
  if (!Object.hasOwn(out, 'technologies')) return null;
  const checked = checkTechnologies(out.technologies ?? []);
  if (checked.error) return checked.error;
  out.technologies = checked.value;
  return null;
}

/** In the order their errors are reported. */
const SPEAKER_EVENT_STEPS = [
  cleanSpeakerEventIds,
  cleanSpeakerEventText,
  cleanSpeakerEventDates,
  cleanSpeakerEventUrls,
  cleanSpeakerEventCoords,
  checkSpeakerEventStatus,
  cleanSpeakerEventTechnologies,
  cleanSpeakerEventShapes,
];

/**
 * The body of an upsert, checked: `{ docId, value, merge }` or `{ error }`.
 * The route/docId is the key, never the body; every other key must be one
 * the hub declares (ADR 0033 §4), or the write is refused.
 */
export function checkSpeakerEventUpsert(body) {
  const { docId, data = {}, merge = true } = body;
  if (!docId || typeof docId !== 'string') return { error: 'docId required' };
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: 'data object required' };
  }
  const checked = validateSpeakerEventData(data);
  if (checked.error) return checked;
  return { docId, value: checked.value, merge, fromSync: body.fromSync === true };
}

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
