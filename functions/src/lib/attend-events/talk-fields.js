/**
 * attend-events/talk-fields.js — the event fields that tie an event to
 * Speaking (#2228): its map position, the talks it holds and the sessions
 * each talk gives there, and the "needs details" flag. Split from fields.js
 * so each file stays short.
 */
import { LIMITS, fail, isObject, listOf, missing, onlyKnown } from './field-checks.js';

/**
 * A map position as "lat, lng" text: two plain numbers with one comma, the
 * shape a talk's `location_coords` uses on Speaking
 * (admin-identity/speaker-event-coords.js), so the two carry across as they
 * are. Latitude -90 to 90, longitude -180 to 180, up to 8 decimals.
 */
const COORDS = /^(-?\d{1,3}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)$/;

export function coordsOf(value, field = 'locationCoords') {
  if (missing(value) || value === '') return '';
  const match = typeof value === 'string' ? COORDS.exec(value.trim()) : null;
  const lat = match ? Number(match[1]) : NaN;
  const lng = match ? Number(match[2]) : NaN;
  if (!match || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    fail(`${field} must be a latitude and a longitude with a comma between, such as 12.5, -45.25, or empty.`);
  }
  return `${match[1]}, ${match[2]}`;
}

/**
 * A talk on Speaking is a `speakerevents` document id. Manual talks are
 * `event-<number>`, a talk made from an event is `attend-<uuid>`, and older
 * ones carry a Sessionize id; all are letters, digits and - _ . : only.
 */
const TALK_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,149}$/;
export const isTalkId = (value) => typeof value === 'string' && TALK_ID.test(value);

/** A Session Catalog entry's id: its slug (the catalog's own model.js, SLUG_PATTERN). */
const SESSION_ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
export const isSessionId = (value) => typeof value === 'string' && SESSION_ID.test(value);

/**
 * The talks this event holds (#2228): each a talk on Speaking, with the
 * sessions from the Session Catalog it gives there, and whether it was made
 * from this event and still needs its details filled in on Speaking.
 * A talk is listed once; a session once per talk.
 */
export function talksOf(value) {
  const seen = new Set();
  return listOf(value, 'talks', LIMITS.talks).map((entry, index) => {
    const where = `talks[${index}]`;
    if (!isObject(entry)) fail(`${where} must be an object.`);
    onlyKnown(entry, ['id', 'sessionIds', 'needsDetails'], where);
    if (!isTalkId(entry.id)) fail(`${where}.id is not a talk on Speaking.`);
    if (seen.has(entry.id)) fail(`${where} is listed twice.`);
    seen.add(entry.id);
    const sessionIds = listOf(entry.sessionIds, `${where}.sessionIds`, LIMITS.sessionsPerTalk);
    sessionIds.forEach((id, i) => {
      if (!isSessionId(id)) fail(`${where}.sessionIds[${i}] is not a session in the Session Catalog.`);
    });
    return {
      id: entry.id,
      sessionIds: [...new Set(sessionIds)],
      needsDetails: entry.needsDetails === true,
    };
  });
}

/**
 * A stored talks list, read entry by entry: an entry that no longer passes
 * is left out on its own, never the whole list, so a save made from this
 * read cannot drop every link because one entry went bad.
 */
export function storedTalksOf(value) {
  if (!Array.isArray(value)) return [];
  const kept = [];
  for (const entry of value) {
    if (kept.length >= LIMITS.talks) break;
    try {
      const [talk] = talksOf([entry]);
      if (!kept.some((other) => other.id === talk.id)) kept.push(talk);
    } catch {
      // Left out; the rest are kept.
    }
  }
  return kept;
}

export function flagOf(value, field) {
  if (missing(value)) return false;
  if (typeof value !== 'boolean') fail(`${field} must be true or false.`);
  return value;
}
