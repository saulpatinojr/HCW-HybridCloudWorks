/**
 * attend-events/handlers.js — the routes behind the owner's Events page,
 * /admin/events (#2228): events the owner wants to ATTEND, with their trip,
 * costs and who pays. The Speaking page tracks talks; this tracks going.
 *
 *   GET    cms/attend-events                               one page of events, soonest first
 *                                                           (?limit=, ?continuationToken= for the next)
 *   POST   cms/attend-events                               a new event { fields }
 *   GET    cms/attend-events/{id}                          one event
 *   PUT    cms/attend-events/{id}                          save { fields, etag }
 *   DELETE cms/attend-events/{id}                          remove { etag }
 *   POST   cms/attend-events/{id}/trip-items               add a trip item { fields }
 *   PUT    cms/attend-events/{id}/trip-items/{itemId}      change one { fields }
 *   DELETE cms/attend-events/{id}/trip-items/{itemId}      remove one
 *   POST   cms/attend-events/{id}/talk                     make (or find) its talk on Speaking
 *   GET    cms/attend-events/for-talk/{talkId}             the events that list a talk
 *   POST   cms/attend-events/for-talk/{talkId}             make (or find) the event for a talk
 *
 * Events and talks are one system (talk-links.js): an event lists its talks
 * on Speaking, and each talk the sessions from the Session Catalog it gives.
 *
 * OWNER ONLY. Every route, reads included, asks for EVENTS_ROLE
 * (super_admin, the owner's own role, as the Session Catalog does). None is
 * public, no agent key may reach any of them (agent-content/admin-access.js
 * lists none), and nothing here books, registers or buys anything: these are
 * the owner's notes about a trip, nothing more.
 *
 * NOTHING PRIVATE IN A LOG OR AN AUDIT ROW. Where, when, how much and who
 * pays are the owner's own. A failure is logged by its code
 * (http/error-response.js); an audit row carries the event's id, the trip
 * item's id and the NAMES of the fields a change touched, never a value.
 * Every answer says `Cache-Control: private, no-store`.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import {
  EVENT_FIELDS,
  LIMITS,
  compareTripItems,
  isTalkId,
  isTripId,
  parseEventFields,
  parseTripFields,
  storedEventFields,
  storedTripItem,
} from './fields.js';
import { EVENTS_ROLE } from './lists.js';
import { eventFromTalk, talkFromEvent } from './talk-links.js';
import {
  EventConflictError,
  EventLimitError,
  EventNotFoundError,
  buildEventDoc,
  changeTripItems,
  createEventDoc,
  deleteEventDoc,
  eventDocId,
  isEventId,
  listEventPage,
  listEventsForTalk,
  readEventDoc,
  replaceEventDoc,
} from './store.js';

/** The largest request: an event with every list full and every text at its limit fits well inside. */
export const MAX_REQUEST_BYTES = 64 * 1024;

export const AUDIT_ACTIONS = Object.freeze({
  created: 'attend_event_created',
  updated: 'attend_event_updated',
  deleted: 'attend_event_deleted',
  tripAdded: 'attend_event_trip_item_added',
  tripUpdated: 'attend_event_trip_item_updated',
  tripDeleted: 'attend_event_trip_item_deleted',
  madeFromTalk: 'attend_event_made_from_talk',
  talkMade: 'attend_event_talk_made',
});

const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

/** A refusal from the shared role check, with the no-store header added. */
const withNoStore = (answer) => ({
  ...answer,
  headers: { ...(answer.headers || {}), 'Cache-Control': 'private, no-store' },
});

class Refusal extends Error {
  constructor(status, code, error) {
    super(code);
    this.response = reply(status, { ok: false, code, error });
  }
}

/** A refusal this code wrote answers as itself; anything else is the fixed failure sentence. */
function answerFor(error, context, what, request) {
  if (error instanceof Refusal) return error.response;
  if (isAuthoredError(error) && Number.isInteger(error.status) && error.status < 500) {
    return reply(error.status, {
      ok: false,
      code: error.code || 'INVALID',
      error: authoredMessage(error, `Could not ${what}.`),
    });
  }
  const answer = errorResponse(context, `Failed to ${what}`, error, 500, request);
  return withNoStore(answer);
}

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new Refusal(413, 'TOO_LARGE', 'The request is too large to be an event.');
  return read.body;
}

const readEtag = (body) => {
  const { etag } = body;
  if (typeof etag !== 'string' || !etag || etag.length > 200) {
    throw new Refusal(400, 'ETAG_REQUIRED', 'Reload the event and try again.');
  }
  return etag;
};

const eventIdOf = (request) => {
  const id = String(request.params?.id || '');
  if (!isEventId(id)) throw new EventNotFoundError();
  return id;
};

const tripIdOf = (request) => {
  const id = String(request.params?.itemId || '');
  if (!isTripId(id)) throw new EventNotFoundError('trip item');
  return id;
};

/** An event as the page is sent it: checked fields, sorted trip items, the ETag; none of Cosmos's own fields. */
export function presentEvent(doc) {
  const tripItems = (Array.isArray(doc?.tripItems) ? doc.tripItems : [])
    .map(storedTripItem)
    .filter(Boolean)
    .sort(compareTripItems);
  return {
    id: doc.id,
    ...storedEventFields(doc),
    tripItems,
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : null,
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : null,
    etag: typeof doc._etag === 'string' ? doc._etag : null,
  };
}

/** Soonest first; an event with no readable start date last. */
const compareEvents = (a, b) =>
  (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.name.localeCompare(b.name);

/** The names of the event fields whose values differ. Names only, for the audit row. */
function changedFields(before, after) {
  return EVENT_FIELDS.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
}

const audit = (ctx, action, { user, context, eventId, tripItemId = null, talkId = null, fields = null }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `admin_config:${eventId}`,
    details: {
      eventId,
      ...(tripItemId ? { tripItemId } : {}),
      ...(talkId ? { talkId } : {}),
      ...(fields ? { fields } : {}),
    },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

function guarded(ctx, what, work) {
  return async (request, context) => {
    const auth = await ctx.guard.requireRole(request, EVENTS_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
}

/** A query value, from the Functions request's URLSearchParams or a plain object. */
const queryValue = (request, name) => {
  const query = request?.query;
  const value = typeof query?.get === 'function' ? query.get(name) : query?.[name];
  return typeof value === 'string' && value ? value : null;
};

/**
 * One page of the list. `continuationToken` is null on the last page; the
 * page asks again with it until then. Sorted within the page; the page sorts
 * the whole list it gathered.
 */
async function list(ctx, request) {
  const token = queryValue(request, 'continuationToken');
  if (token && token.length > 4096) throw new Refusal(400, 'INVALID_CURSOR', 'Reload the list from the start.');
  const { docs, continuationToken } = await listEventPage(ctx.store, {
    limit: queryValue(request, 'limit') ?? undefined,
    continuationToken: token,
  });
  const events = docs.map(presentEvent).sort(compareEvents);
  return reply(200, { ok: true, events, total: events.length, continuationToken });
}

async function get(ctx, request) {
  const doc = await readEventDoc(ctx.store, eventIdOf(request));
  if (!doc) throw new EventNotFoundError();
  return reply(200, { ok: true, event: presentEvent(doc) });
}

async function create(ctx, request, context, user) {
  const body = await readBody(request);
  const fields = parseEventFields(body.fields);
  const at = ctx.now().toISOString();
  const doc = buildEventDoc({ id: eventDocId(ctx.uuid()), fields, tripItems: [], createdAt: at, updatedAt: at });
  const stored = await createEventDoc(ctx.store, doc);
  await audit(ctx, AUDIT_ACTIONS.created, { user, context, eventId: doc.id });
  return reply(201, { ok: true, event: presentEvent(stored) });
}

async function update(ctx, request, context, user) {
  const id = eventIdOf(request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const fields = parseEventFields(body.fields);
  const current = await readEventDoc(ctx.store, id);
  if (!current) throw new EventNotFoundError();
  if (current._etag !== etag) throw new EventConflictError();
  const changed = changedFields(storedEventFields(current), fields);
  const doc = buildEventDoc({
    id,
    fields,
    tripItems: Array.isArray(current.tripItems) ? current.tripItems : [],
    createdAt: typeof current.createdAt === 'string' ? current.createdAt : ctx.now().toISOString(),
    updatedAt: ctx.now().toISOString(),
  });
  const stored = await replaceEventDoc(ctx.store, doc, etag);
  await audit(ctx, AUDIT_ACTIONS.updated, { user, context, eventId: id, fields: changed });
  return reply(200, { ok: true, event: presentEvent(stored) });
}

async function remove(ctx, request, context, user) {
  const id = eventIdOf(request);
  const etag = readEtag(await readBody(request));
  await deleteEventDoc(ctx.store, id, etag);
  await audit(ctx, AUDIT_ACTIONS.deleted, { user, context, eventId: id });
  return reply(200, { ok: true, id });
}

async function addTrip(ctx, request, context, user) {
  const id = eventIdOf(request);
  const fields = parseTripFields((await readBody(request)).fields);
  const row = { id: ctx.uuid(), ...fields };
  const { doc } = await changeTripItems(
    ctx.store,
    id,
    (items) => {
      if (items.length >= LIMITS.tripItems) {
        throw new EventLimitError(`An event can hold at most ${LIMITS.tripItems} trip items.`);
      }
      return { tripItems: [...items, row], result: row };
    },
    { now: ctx.now }
  );
  await audit(ctx, AUDIT_ACTIONS.tripAdded, { user, context, eventId: id, tripItemId: row.id });
  return reply(201, { ok: true, tripItem: row, event: presentEvent(doc) });
}

async function updateTrip(ctx, request, context, user) {
  const id = eventIdOf(request);
  const itemId = tripIdOf(request);
  const fields = parseTripFields((await readBody(request)).fields);
  const row = { id: itemId, ...fields };
  const { doc, result } = await changeTripItems(
    ctx.store,
    id,
    (items) => {
      const before = items.find((item) => item?.id === itemId);
      if (!before) throw new EventNotFoundError('trip item');
      const changed = Object.keys(fields).filter((field) => before[field] !== fields[field]);
      return { tripItems: items.map((item) => (item?.id === itemId ? row : item)), result: changed };
    },
    { now: ctx.now }
  );
  await audit(ctx, AUDIT_ACTIONS.tripUpdated, { user, context, eventId: id, tripItemId: itemId, fields: result });
  return reply(200, { ok: true, tripItem: row, event: presentEvent(doc) });
}

async function removeTrip(ctx, request, context, user) {
  const id = eventIdOf(request);
  const itemId = tripIdOf(request);
  const { doc } = await changeTripItems(
    ctx.store,
    id,
    (items) => {
      if (!items.some((item) => item?.id === itemId)) throw new EventNotFoundError('trip item');
      return { tripItems: items.filter((item) => item?.id !== itemId), result: null };
    },
    { now: ctx.now }
  );
  await audit(ctx, AUDIT_ACTIONS.tripDeleted, { user, context, eventId: id, tripItemId: itemId });
  return reply(200, { ok: true, id: itemId, event: presentEvent(doc) });
}

const talkIdOf = (request) => String(request.params?.talkId || '');

/** The events that list a talk, for the talk's own page on Speaking. */
async function forTalk(ctx, request) {
  const talkId = talkIdOf(request);
  const docs = isTalkId(talkId) ? await listEventsForTalk(ctx.store, talkId) : [];
  return reply(200, { ok: true, events: docs.map(presentEvent).sort(compareEvents) });
}

async function fromTalk(ctx, request, context, user) {
  const talkId = talkIdOf(request);
  const { doc, created } = await eventFromTalk(ctx, talkId);
  if (created) await audit(ctx, AUDIT_ACTIONS.madeFromTalk, { user, context, eventId: doc.id, talkId });
  return reply(created ? 201 : 200, { ok: true, created, event: presentEvent(doc) });
}

async function makeTalk(ctx, request, context, user) {
  const id = eventIdOf(request);
  const { doc, talkId, created } = await talkFromEvent(ctx, id, user);
  if (created) await audit(ctx, AUDIT_ACTIONS.talkMade, { user, context, eventId: id, talkId });
  return reply(created ? 201 : 200, { ok: true, created, talkId, event: presentEvent(doc) });
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, readDoc: Function, createDoc: Function, replaceDocIfMatch: Function, deleteDocIfMatch: Function, upsertDoc: Function }} deps.store
 *        upsertDoc only for the audit row
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createAttendEventHandlers({ guard, store, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { guard, store, now, uuid };
  return {
    list: guarded(ctx, 'list the events', (request) => list(ctx, request)),
    get: guarded(ctx, 'read the event', (request) => get(ctx, request)),
    create: guarded(ctx, 'save the event', (r, c, u) => create(ctx, r, c, u)),
    update: guarded(ctx, 'save the event', (r, c, u) => update(ctx, r, c, u)),
    remove: guarded(ctx, 'delete the event', (r, c, u) => remove(ctx, r, c, u)),
    addTrip: guarded(ctx, 'save the trip item', (r, c, u) => addTrip(ctx, r, c, u)),
    updateTrip: guarded(ctx, 'save the trip item', (r, c, u) => updateTrip(ctx, r, c, u)),
    removeTrip: guarded(ctx, 'delete the trip item', (r, c, u) => removeTrip(ctx, r, c, u)),
    forTalk: guarded(ctx, 'read the events for this talk', (request) => forTalk(ctx, request)),
    fromTalk: guarded(ctx, 'make the event for this talk', (r, c, u) => fromTalk(ctx, r, c, u)),
    makeTalk: guarded(ctx, 'make the talk for this event', (r, c, u) => makeTalk(ctx, r, c, u)),
  };
}
