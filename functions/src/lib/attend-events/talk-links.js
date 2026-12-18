/**
 * attend-events/talk-links.js — events and talks as one system (#2228).
 *
 * A talk on Speaking (a `speakerevents` document) is the speaking side of an
 * event: the event holds the shared facts (when, where, the trip, the costs)
 * and the talk holds what is said there (sessions, slides, the public
 * listing). The link is kept on the EVENT, in its `talks` list, never on the
 * talk: a talk can be published and an event never is, so nothing about an
 * event reaches a talk's stored record.
 *
 * Two hand-offs, each safe to repeat (a second try finds the first result):
 *
 *  - eventFromTalk: an event made from a talk. Its id is worked out from the
 *    talk's id (eventIdForTalk), so a second press, or two tabs at once,
 *    land on the same event. Only what a talk holds is carried across (name,
 *    first day, place, web page, map position, status, the call for papers
 *    deadline as a reminder); everything else is left empty and the event is
 *    marked `needsDetails`, which the Events page shows until the owner has
 *    filled it in.
 *
 *  - talkFromEvent: a talk made from an event, with the id `attend-<uuid of
 *    the event>`. It is made hidden (`display: false`) and with no sessions,
 *    so nothing appears on the public site until the owner has written it
 *    and ticked it for display on Speaking. The event lists it with
 *    `needsDetails: true`, shown on both pages until the owner marks it done.
 *
 * Only the owner reaches either (EVENTS_ROLE, as every Events route), and
 * the audit rows carry ids only, never a value.
 */
import { createHash } from 'node:crypto';

import { normalizeSpeakerEventDate, validateSpeakerEventData } from '../admin-identity/speaker-event-rules.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { actorName } from '../auth/actor-name.js';
import { AuthoredError } from '../http/error-response.js';
import { LIMITS, coordsOf, isTalkId, parseEventFields, storedEventFields } from './fields.js';
import { EVENT_STATUS_FROM_TALK, TALK_STATUS_FROM_EVENT } from './lists.js';
import {
  EVENT_ID_PREFIX,
  EventNotFoundError,
  buildEventDoc,
  changeEvent,
  createEventDoc,
  eventDocId,
  listEventsForTalk,
  readEventDoc,
} from './store.js';

export const TALKS_CONTAINER = 'speakerevents';
/** The id prefix of a talk made from an event. */
export const TALK_ID_PREFIX = 'attend-';
/** The reminder line a talk's call for papers deadline becomes on its event. */
export const CFP_REMINDER = 'Call for papers closes';

export class TalkLinkError extends AuthoredError {
  constructor(message, { code = 'INVALID', status = 400 } = {}) {
    super(message, { code, status });
  }
}

/** A UUID-shaped string worked out from `key`, the same every time. */
export function uuidFromKey(key) {
  const hex = createHash('sha256').update(String(key)).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The id of the event made from a talk: the same for the same talk, every time. */
export const eventIdForTalk = (talkId) => eventDocId(uuidFromKey(`talk:${talkId}`));

/** The id of the talk made from an event. */
export const talkIdForEvent = (eventId) => `${TALK_ID_PREFIX}${eventId.slice(EVENT_ID_PREFIX.length)}`;

const isMissing = (error) => (error?.code ?? error?.statusCode) === 404;

/** A talk's stored document, or null when there is none. */
async function readTalk(store, talkId) {
  try {
    return (await store.readDoc(TALKS_CONTAINER, talkId, talkId)) || null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/**
 * Whether the event lists the talk now. A press that overlapped this one may
 * have linked the talk this press made; then the talk stays. A read that
 * fails answers yes, so nothing is taken away when that cannot be told.
 */
async function eventListsTalk(store, eventId, talkId) {
  try {
    const doc = await readEventDoc(store, eventId);
    return Boolean(doc) && listsTalk(storedEventFields(doc), talkId);
  } catch {
    return true;
  }
}

/** Best effort: the original failure is the answer, so a failed clean-up is not thrown. */
async function removeMadeTalk(store, talkId, made) {
  if (!made?._etag) return;
  try {
    await store.deleteDocIfMatch(TALKS_CONTAINER, talkId, made._etag, talkId);
  } catch {
    // Changed since, or gone already: leave it.
  }
}

const textOr = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** A talk's map position as "lat, lng" text, from any shape Speaking accepts; '' when none. */
export function coordsFromTalk(value) {
  let text = '';
  if (typeof value === 'string') text = value;
  else if (value && typeof value === 'object') {
    const lat = value.lat ?? value.latitude ?? value._lat;
    const lng = value.lng ?? value.longitude ?? value._long;
    if (typeof lat === 'number' && typeof lng === 'number') text = `${lat}, ${lng}`;
  }
  try {
    return coordsOf(text);
  } catch {
    return '';
  }
}

/**
 * An event's fields from a talk: what carries across, checked, and nothing
 * else. A carried value that does not pass the event's own checks is left
 * empty rather than refusing the whole hand-off.
 */
export function eventFieldsFromTalk(talk, talkId) {
  const startDate = normalizeSpeakerEventDate(talk?.date);
  if (!startDate) {
    throw new TalkLinkError('This talk has no date yet. Add its date on Speaking, then try again.', {
      code: 'NO_DATE',
    });
  }
  const place = textOr(talk.location, 300);
  const cfp = normalizeSpeakerEventDate(talk.cfpDeadline);
  const required = {
    name: textOr(talk.eventName, 200) || textOr(talk.name, 200) || 'Event for a talk',
    startDate,
    talks: [{ id: talkId, sessionIds: [], needsDetails: false }],
    needsDetails: true,
  };
  const carried = {
    ...required,
    city: place.length <= 120 ? place : '',
    venueAddress: place.length > 120 ? place : '',
    websiteUrl: textOr(talk.eventUrl, 500),
    locationCoords: coordsFromTalk(talk.location_coords),
    status: EVENT_STATUS_FROM_TALK[talk.status] || 'interested',
    keyDates: cfp ? [{ label: CFP_REMINDER, date: cfp }] : [],
  };
  try {
    return parseEventFields(carried);
  } catch {
    return parseEventFields(required);
  }
}

/** A talk's fields from an event, checked by Speaking's own rules; hidden and without sessions. */
export function talkDataFromEvent(fields) {
  const data = {
    eventName: fields.name,
    name: fields.name,
    date: fields.startDate,
    location: [fields.venue, fields.city].filter(Boolean).join(', ') || null,
    eventUrl: fields.websiteUrl || null,
    location_coords: fields.locationCoords || null,
    status: TALK_STATUS_FROM_EVENT[fields.status] || 'idea',
    display: false,
    sessions: [],
  };
  const checked = validateSpeakerEventData(data);
  if (!checked.error) return checked.value;
  // A value Speaking would refuse is left out, never the hand-off.
  return validateSpeakerEventData({ ...data, eventUrl: null, location_coords: null, location: null }).value;
}

const listsTalk = (fields, talkId) => fields.talks.some((talk) => talk.id === talkId);

/** Add `entry` to a stored event's talks, unless it is already there. Pure, for changeEvent. */
function withTalk(entry) {
  return (doc) => {
    const fields = storedEventFields(doc);
    if (listsTalk(fields, entry.id)) return { doc, result: false };
    const talks = parseEventFields({ ...fields, talks: [...fields.talks, entry] }).talks;
    return { doc: { ...doc, talks }, result: true };
  };
}

/**
 * The event for a talk: the one that already lists it, or a new one made from
 * it. Answers `{ doc, created }`.
 */
export async function eventFromTalk(ctx, talkId) {
  if (!isTalkId(talkId)) throw new TalkLinkError('That is not a talk on Speaking.', { code: 'BAD_ID' });
  const talk = await readTalk(ctx.store, talkId);
  if (!talk) throw new EventNotFoundError('talk');
  const [listed] = await listEventsForTalk(ctx.store, talkId);
  if (listed) return { doc: listed, created: false };

  const id = eventIdForTalk(talkId);
  const made = await readEventDoc(ctx.store, id);
  if (made) {
    // Made before and unlinked since: link it again rather than make a second.
    const { doc } = await changeEvent(ctx.store, id, withTalk({ id: talkId, sessionIds: [], needsDetails: false }), {
      now: ctx.now,
    });
    return { doc, created: false };
  }
  const fields = eventFieldsFromTalk(talk, talkId);
  const at = ctx.now().toISOString();
  try {
    const doc = await createEventDoc(
      ctx.store,
      buildEventDoc({ id, fields, tripItems: [], createdAt: at, updatedAt: at })
    );
    return { doc, created: true };
  } catch (error) {
    // Another tab made it a moment ago: that one is the answer.
    if (!isAlreadyExists(error)) throw error;
    const doc = await readEventDoc(ctx.store, id);
    if (!doc) throw error;
    return { doc, created: false };
  }
}

/**
 * The talk for an event: made hidden on Speaking if it is not there yet, and
 * listed on the event. Answers `{ doc, talkId, created }`.
 */
export async function talkFromEvent(ctx, eventId, user) {
  const current = await readEventDoc(ctx.store, eventId);
  if (!current) throw new EventNotFoundError();
  const talkId = talkIdForEvent(eventId);
  const fields = storedEventFields(current);
  if (!fields.name || !fields.startDate) {
    throw new TalkLinkError('Give the event a name and a first day before making its talk.');
  }
  // Refused before anything is made, so no hidden talk is left with no event.
  if (!listsTalk(fields, talkId) && fields.talks.length >= LIMITS.talks) {
    throw new TalkLinkError(`An event can hold at most ${LIMITS.talks} talks.`, { code: 'LIMIT' });
  }
  const at = ctx.now().toISOString();
  // Stamped the way Speaking's own saves stamp a talk.
  const by = actorName(user);
  let created = false;
  let made = null;
  if (!(await readTalk(ctx.store, talkId))) {
    try {
      made = await ctx.store.createDoc(TALKS_CONTAINER, {
        id: talkId,
        ...talkDataFromEvent(fields),
        createdAt: at,
        createdBy: by,
        updatedAt: at,
        updatedBy: by,
      });
      created = true;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
  }
  let doc;
  try {
    ({ doc } = await changeEvent(ctx.store, eventId, withTalk({ id: talkId, sessionIds: [], needsDetails: true }), {
      now: ctx.now,
    }));
  } catch (error) {
    // The talk this press made is taken away again, so a failed hand-off
    // leaves no hidden talk that no event lists. Only that talk, and only as
    // it was made: if anything changed it since, it stays.
    if (created && !(await eventListsTalk(ctx.store, eventId, talkId))) await removeMadeTalk(ctx.store, talkId, made);
    throw error;
  }
  return { doc, talkId, created };
}
