/**
 * speaker-event-rules.js — what `upsertSpeakerEvent` accepts (ADR 0033 §4).
 * Pure: the handlers are in ./speaker-events.js, and admin-identity.js
 * re-exports the public names so callers and tests are unchanged.
 */
import { SPEAKER_EVENT_COORD_KEYS, cleanSpeakerEventCoords } from './speaker-event-coords.js';
import { normalizeSpeakerEventDate } from './speaker-event-dates.js';
import { cleanEvidence, cleanSessions, isHttpUrl } from './speaker-event-lists.js';
import { SPEAKER_EVENT_SYNC_FIELDS, syncFillFor } from './speaker-event-sync.js';
import {
  SPEAKER_EVENT_TECHNOLOGIES_MAX,
  SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS,
  cleanSpeakerEventTechnologies,
} from './speaker-event-technologies.js';

export { normalizeSpeakerEventDate };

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

/** The refusal for a save that names a field a talk does not have. */
export const UNKNOWN_FIELD_SENTENCE = 'The save names a field a talk does not have, so nothing was saved.';
const SPEAKER_EVENT_DATE_FIELDS = ['date', 'cfpDeadline'];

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
  // The sentence names nothing that was sent, like every other sentence here (#2016).
  if (unknown.length) return { error: UNKNOWN_FIELD_SENTENCE };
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
 * Empty text, or text of spaces, is read as null ("none"), as an empty box
 * is for every other field (#2016).
 */
function cleanSpeakerEventIds(out) {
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

export { SPEAKER_EVENT_COORD_KEYS };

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

/**
 * The web addresses inside `sessions` (slidesUrl, videoUrl) and `evidence`
 * (url) are held to the same 2,048 characters as the talk's own addresses,
 * and an address over it is refused with a sentence rather than cut or
 * dropped (#2016). Anything that is not a web address is left to the list
 * cleaners below, which drop it as before. The sentence names the list,
 * never the address.
 */
const LIST_URL_KEYS = { sessions: ['slidesUrl', 'videoUrl'], evidence: ['url'] };

function checkSpeakerEventListUrls(out) {
  for (const [list, keys] of Object.entries(LIST_URL_KEYS)) {
    if (!Array.isArray(out[list])) continue;
    const tooLong = out[list].some(
      (row) =>
        row &&
        typeof row === 'object' &&
        keys.some((key) => isHttpUrl(row[key]) && row[key].trim().length > SPEAKER_EVENT_URL_MAX_CHARS)
    );
    if (tooLong) return `${list} takes web addresses of at most ${SPEAKER_EVENT_URL_MAX_CHARS} characters`;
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

export { SPEAKER_EVENT_TECHNOLOGIES_MAX, SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS };

/** In the order their errors are reported. */
const SPEAKER_EVENT_STEPS = [
  cleanSpeakerEventIds,
  cleanSpeakerEventText,
  cleanSpeakerEventDates,
  cleanSpeakerEventUrls,
  checkSpeakerEventListUrls,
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

export { SPEAKER_EVENT_SYNC_FIELDS, syncFillFor };
