/**
 * attend-events/store.js — where the owner's events to attend are kept
 * (#2228), and how they are changed without two browser tabs losing each
 * other's work.
 *
 * ONE SMALL DOCUMENT PER EVENT, in `admin_config` under the constant
 * partition every other admin setting uses, the same way the Community Days
 * notes are kept (community-days/notes.js). So there is no new container and
 * no Terraform change for storage. Its id is `attend_event_<uuid>`; its trip
 * items are a list inside it, so an event and its trip are read, backed up
 * and deleted together.
 *
 * TWO KINDS OF WRITE.
 *  - An event's own fields are saved, and an event is deleted, only if the
 *    document still carries the ETag (the version stamp Cosmos gives each
 *    document) the page last read. Otherwise the answer is 409 and nothing is
 *    written, so one tab never silently overwrites another's edit.
 *  - A trip item is added, changed or removed by reading the event, changing
 *    that one item and writing under the ETag just read. A lost race (412)
 *    reads again and re-applies the same change, up to WRITE_ATTEMPTS times:
 *    two tabs adding different trip items both land. The change is a pure
 *    function of what was read for that reason.
 *
 * TWO KINDS OF READ, both bounded.
 *  - The Events page reads the list a page at a time (listEventPage): at most
 *    LIST_PAGE_MAX events per answer, with Cosmos's continuation token for
 *    the next page, so no event is ever left out because there are many.
 *  - The Calendar reads only the events that have something in its window
 *    (listEventsInWindow). Each document carries `spanFirst` and `spanLast`,
 *    the first and last day of anything it holds (its days, key dates, price
 *    windows and trip items), written on every save; the query asks for the
 *    spans that overlap the window, reads only the fields a Calendar item
 *    uses (never costs, notes or who pays), and stops at PER_SOURCE_LIMIT,
 *    the same ceiling as every other Calendar source.
 *
 * No public route, snapshot or export to the site reads these documents
 * (no-leak.test.js holds that).
 */
import { PER_SOURCE_LIMIT, dayParams } from '../calendar/items.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';

export const CONTAINER = 'admin_config';
export const EVENT_DOC_TYPE = 'attend_event';
export const EVENT_ID_PREFIX = 'attend_event_';
/** The most events one page of the list answers, and the page size when none is asked for. */
export const LIST_PAGE_MAX = 200;
export const LIST_PAGE_DEFAULT = 100;
/** Reads that find the document changed before a trip write lands, before giving up. */
export const WRITE_ATTEMPTS = 5;

// Anchored at both ends: the whole rest of the id must be one lower-case
// UUID, nothing before or after it (store.test.js holds a trailing
// character, a trailing newline and upper case to that).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `value` is an event id this code made, and nothing more. */
export const isEventId = (value) =>
  typeof value === 'string' &&
  value.startsWith(EVENT_ID_PREFIX) &&
  UUID.test(value.slice(EVENT_ID_PREFIX.length));

export const eventDocId = (uuid) => `${EVENT_ID_PREFIX}${uuid}`;

export class EventNotFoundError extends AuthoredError {
  constructor(what = 'event') {
    super(`That ${what} no longer exists. Reload the page to see the current list.`, {
      code: 'NOT_FOUND',
      status: 404,
    });
  }
}

export class EventConflictError extends AuthoredError {
  constructor() {
    super(
      'This event was changed somewhere else since the page read it, so nothing was saved. Reload it and make the change again.',
      { code: 'CONFLICT', status: 409 }
    );
  }
}

export class EventLimitError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'LIMIT', status: 400 });
  }
}

export class EventCursorError extends AuthoredError {
  constructor() {
    super('That page of the list is no longer valid. Reload the list from the start.', {
      code: 'INVALID_CURSOR',
      status: 400,
    });
  }
}

const isMissing = (error) => (error?.code ?? error?.statusCode) === 404;

const SCOPE_PARAMS = () => [
  { name: '@scope', value: ADMIN_CONFIG_PARTITION },
  { name: '@type', value: EVENT_DOC_TYPE },
];

const isEventRow = (row) => row?.docType === EVENT_DOC_TYPE && isEventId(row.id);

const PAGE_QUERY = 'SELECT * FROM c WHERE c.configScope = @scope AND c.docType = @type';

/**
 * One page of the stored events, and the token for the next page (null on the
 * last). A token Cosmos no longer accepts is the caller's to restart, not a
 * fault, so it answers EventCursorError (400).
 *
 * @returns {Promise<{ docs: object[], continuationToken: string|null }>}
 */
export async function listEventPage(store, { limit = LIST_PAGE_DEFAULT, continuationToken = null } = {}) {
  const size = Math.min(Math.max(Math.trunc(Number(limit)) || LIST_PAGE_DEFAULT, 1), LIST_PAGE_MAX);
  let page;
  try {
    page = await store.queryDocsPage(CONTAINER, PAGE_QUERY, SCOPE_PARAMS(), {
      partitionKey: ADMIN_CONFIG_PARTITION,
      maxItemCount: size,
      continuationToken: continuationToken || undefined,
    });
  } catch (error) {
    if (continuationToken && (error?.code ?? error?.statusCode) === 400) throw new EventCursorError();
    throw error;
  }
  const rows = Array.isArray(page?.resources) ? page.resources : [];
  return { docs: rows.filter(isEventRow), continuationToken: page?.continuationToken || null };
}

/**
 * The fields a Calendar item is made from. Costs, notes, payers and links are not read;
 * of the two lists, only the parts in CALENDAR_LIST_PARTS are.
 */
export const CALENDAR_FIELDS = Object.freeze([
  'id',
  'docType',
  'name',
  'startDate',
  'endDate',
  'city',
  'color',
  'status',
  'keyDates',
  'priceWindows',
  'tripItems',
]);

// A document saved before spans were written has none, so it is read and
// the collector's own window check decides (no such document exists in
// production: the routes had not been deployed when spans were added).
/**
 * The parts of a list field a Calendar item is made from. The rest stays in
 * the database: a price window's amount, and a trip item's notes and link.
 */
export const CALENDAR_LIST_PARTS = Object.freeze({
  priceWindows: Object.freeze(['label', 'endsOn']),
  tripItems: Object.freeze(['id', 'title', 'date', 'time', 'type']),
});

/** One field of the Calendar read: a list field takes only its named parts. */
function calendarSelect(field) {
  const parts = CALENDAR_LIST_PARTS[field];
  if (!parts) return `c.${field}`;
  const object = parts.map((part) => `${part}: x.${part}`).join(', ');
  return `ARRAY(SELECT VALUE { ${object} } FROM x IN c.${field}) AS ${field}`;
}

const WINDOW_QUERY = `SELECT TOP ${PER_SOURCE_LIMIT} ${CALENDAR_FIELDS.map(calendarSelect).join(', ')} FROM c WHERE c.configScope = @scope AND c.docType = @type AND ((IS_STRING(c.spanFirst) AND IS_STRING(c.spanLast) AND c.spanFirst < @toDay AND c.spanLast >= @fromDay) OR NOT IS_STRING(c.spanFirst) OR NOT IS_STRING(c.spanLast))`;

/** The events that hold anything on a day of the window, Calendar fields only, at most PER_SOURCE_LIMIT. */
export async function listEventsInWindow(store, { from, to }) {
  const rows = await store.queryDocs(CONTAINER, WINDOW_QUERY, [...SCOPE_PARAMS(), ...dayParams(from, to)], {
    partitionKey: ADMIN_CONFIG_PARTITION,
  });
  return (Array.isArray(rows) ? rows : []).filter(isEventRow);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The first and last day of anything an event holds: its own days, its key
 * dates, the end of each price window and each trip item's date. Null for
 * both when it holds no day at all.
 */
export function eventSpan(fields, tripItems) {
  const days = [
    fields?.startDate,
    fields?.endDate,
    ...(Array.isArray(fields?.keyDates) ? fields.keyDates.map((entry) => entry?.date) : []),
    ...(Array.isArray(fields?.priceWindows) ? fields.priceWindows.map((entry) => entry?.endsOn) : []),
    ...(Array.isArray(tripItems) ? tripItems.map((entry) => entry?.date) : []),
  ]
    .filter((day) => typeof day === 'string' && DAY.test(day))
    .sort();
  return { spanFirst: days[0] ?? null, spanLast: days.at(-1) ?? null };
}

/** One event document, or null. Anything that is not an event (a wrong docType) is null too. */
export async function readEventDoc(store, id) {
  if (!isEventId(id)) return null;
  const doc = await store.readDoc(CONTAINER, id, ADMIN_CONFIG_PARTITION);
  return doc?.docType === EVENT_DOC_TYPE ? doc : null;
}

/** The whole document, every field set (never undefined). */
export function buildEventDoc({ id, fields, tripItems, createdAt, updatedAt }) {
  return {
    id,
    configScope: ADMIN_CONFIG_PARTITION,
    docType: EVENT_DOC_TYPE,
    ...fields,
    tripItems,
    ...eventSpan(fields, tripItems),
    createdAt,
    updatedAt,
  };
}

/** Create a new event document. */
export async function createEventDoc(store, doc) {
  const stored = await store.createDoc(CONTAINER, doc);
  return stored ?? doc;
}

/** Replace an event's document if it is still the version `etag` names. */
export async function replaceEventDoc(store, doc, etag) {
  try {
    const stored = await store.replaceDocIfMatch(
      CONTAINER,
      { ...doc, _etag: etag },
      { partitionKey: ADMIN_CONFIG_PARTITION }
    );
    return stored ?? doc;
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || isMissing(error)) throw new EventConflictError();
    throw error;
  }
}

/** Delete an event's document if it is still the version `etag` names. */
export async function deleteEventDoc(store, id, etag) {
  try {
    await store.deleteDocIfMatch(CONTAINER, id, etag, ADMIN_CONFIG_PARTITION);
  } catch (error) {
    if (isMissing(error)) throw new EventNotFoundError();
    if (isLostWriteRace(error)) throw new EventConflictError();
    throw error;
  }
}

/**
 * Apply `change` to an event document and write it back under the ETag it
 * was read at, reading again after a lost race. `change(doc)` gets the stored
 * document (without Cosmos's own fields) and returns `{ doc, result }`; it
 * must be pure, because it runs again on a fresh read. The span and
 * `updatedAt` are written for it.
 *
 * @returns {Promise<{ doc: object, result: unknown }>}
 */
export async function changeEvent(store, id, change, { now = () => new Date() } = {}) {
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const current = await readEventDoc(store, id);
    if (!current) throw new EventNotFoundError();
    const { _etag, _rid, _self, _attachments, _ts, ...kept } = current;
    const { doc: changed, result } = change(kept);
    // Nothing to change: no write, so the version stamp an open form holds stays good.
    if (changed === kept) return { doc: current, result };
    const tripItems = Array.isArray(changed.tripItems) ? changed.tripItems : [];
    const next = { ...changed, ...eventSpan(changed, tripItems), updatedAt: now().toISOString() };
    try {
      const stored = await store.replaceDocIfMatch(
        CONTAINER,
        { ...next, _etag },
        { partitionKey: ADMIN_CONFIG_PARTITION }
      );
      return { doc: stored ?? next, result };
    } catch (error) {
      if (isMissing(error)) throw new EventNotFoundError();
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new EventConflictError();
}

const TALK_QUERY =
  'SELECT TOP 20 * FROM c WHERE c.configScope = @scope AND c.docType = @type AND EXISTS(SELECT VALUE t FROM t IN c.talks WHERE t.id = @talk)';

/** The events that list a talk on Speaking among their talks (at most 20). */
export async function listEventsForTalk(store, talkId) {
  const rows = await store.queryDocs(CONTAINER, TALK_QUERY, [...SCOPE_PARAMS(), { name: '@talk', value: talkId }], {
    partitionKey: ADMIN_CONFIG_PARTITION,
  });
  return (Array.isArray(rows) ? rows : []).filter(isEventRow);
}

/**
 * Apply `change` to an event's trip items and write the event back under the
 * ETag it was read at, reading again after a lost race.
 *
 * `change(tripItems)` returns `{ tripItems, result }` and must be pure: it
 * runs again on a fresh read. A change that refuses throws an AuthoredError,
 * which leaves the document alone.
 *
 * @returns {Promise<{ doc: object, result: unknown }>}
 */
export async function changeTripItems(store, id, change, options = {}) {
  return changeEvent(
    store,
    id,
    (doc) => {
      const { tripItems, result } = change(Array.isArray(doc.tripItems) ? doc.tripItems : []);
      return { doc: { ...doc, tripItems }, result };
    },
    options
  );
}
