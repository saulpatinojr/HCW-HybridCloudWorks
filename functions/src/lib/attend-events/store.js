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
 * No public route, snapshot or export to the site reads these documents
 * (no-leak.test.js holds that).
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';

export const CONTAINER = 'admin_config';
export const EVENT_DOC_TYPE = 'attend_event';
export const EVENT_ID_PREFIX = 'attend_event_';
/** The most events one list read answers. */
export const LIST_WINDOW = 500;
/** Reads that find the document changed before a trip write lands, before giving up. */
export const WRITE_ATTEMPTS = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `value` is an event id this code made. */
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

const isMissing = (error) => (error?.code ?? error?.statusCode) === 404;

const LIST_QUERY = `SELECT TOP ${LIST_WINDOW} * FROM c WHERE c.configScope = @scope AND c.docType = @type`;

/** Every stored event document. */
export async function listEventDocs(store) {
  const rows = await store.queryDocs(
    CONTAINER,
    LIST_QUERY,
    [
      { name: '@scope', value: ADMIN_CONFIG_PARTITION },
      { name: '@type', value: EVENT_DOC_TYPE },
    ],
    { partitionKey: ADMIN_CONFIG_PARTITION }
  );
  return (Array.isArray(rows) ? rows : []).filter(
    (row) => row?.docType === EVENT_DOC_TYPE && isEventId(row.id)
  );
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
 * Apply `change` to an event's trip items and write the event back under the
 * ETag it was read at, reading again after a lost race.
 *
 * `change(tripItems)` returns `{ tripItems, result }` and must be pure: it
 * runs again on a fresh read. A change that refuses throws an AuthoredError,
 * which leaves the document alone.
 *
 * @returns {Promise<{ doc: object, result: unknown }>}
 */
export async function changeTripItems(store, id, change, { now = () => new Date() } = {}) {
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const current = await readEventDoc(store, id);
    if (!current) throw new EventNotFoundError();
    const { tripItems, result } = change(Array.isArray(current.tripItems) ? current.tripItems : []);
    const { _etag, _rid, _self, _attachments, _ts, ...kept } = current;
    const next = { ...kept, tripItems, updatedAt: now().toISOString() };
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
