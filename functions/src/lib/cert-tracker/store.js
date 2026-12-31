/**
 * cert-tracker/store.js: where Cert Tracker records are kept, and how they
 * are changed without two browser tabs losing each other's work (#2436,
 * design "Storage").
 *
 * ITS OWN CONTAINER, `cert_tracker`, partitioned on /id like
 * the Session Catalog's. The container exists only after the owner's Terraform
 * apply; until then every route answers 503 NOT_PROVISIONED.
 *
 * TWO KINDS OF WRITE, as on the Events page.
 *  - A save of a record's own fields, and a delete, are written only if the
 *    record still carries the ETag (the version stamp Cosmos gives each
 *    document) the Page last read. Otherwise the answer is 409 and nothing
 *    is written.
 *  - A spark added or removed, and a portal check marked done, read the
 *    record, change that one part and write under the ETag just read. A lost
 *    race reads again and re-applies the same change, up to WRITE_ATTEMPTS
 *    times, so two tabs adding different sparks both land. The change is a
 *    pure function of what was read for that reason.
 *
 * A record is read by a query scoped to its own partition rather than a
 * point read: the shared readDoc turns every 404 into null, including the
 * one Cosmos gives when the container itself is missing.
 */
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';
import { OPEN_STATUSES } from './lists.js';
import { CONTAINER, SUMMARY_FIELDS, isRecordId, withoutSystemFields } from './model.js';

export const LIST_PAGE_MAX = 200;
export const LIST_PAGE_DEFAULT = 100;
/** The most open records the deadlines answer reads. */
export const OPEN_READ_MAX = 500;
/** Reads that find the record changed before a part's write lands, before giving up. */
export const WRITE_ATTEMPTS = 5;

export class TrackerNotFoundError extends AuthoredError {
  constructor() {
    super('That record no longer exists. Reload the page to see the current list.', { code: 'NOT_FOUND', status: 404 });
  }
}

export class TrackerConflictError extends AuthoredError {
  constructor() {
    super(
      'This record was changed somewhere else since the page read it, so nothing was saved. Reload it and make the change again.',
      { code: 'CONFLICT', status: 409 }
    );
  }
}

export class TrackerCursorError extends AuthoredError {
  constructor() {
    super('That page of the list is no longer valid. Reload the list from the start.', {
      code: 'INVALID_CURSOR',
      status: 400,
    });
  }
}

const isMissing = (error) => (error?.code ?? error?.statusCode) === 404;

/** A list read that ends in 404: the container itself is not there yet. */
export const isStoreMissing = isMissing;

export const RECORD_QUERY = 'SELECT * FROM c WHERE c.id = @id';

/** One record, or null. */
export async function readRecord(store, id) {
  if (!isRecordId(id)) return null;
  const rows = await store.queryDocs(CONTAINER, RECORD_QUERY, [{ name: '@id', value: id }], { partitionKey: id });
  const doc = Array.isArray(rows) ? rows[0] : null;
  return doc && isRecordId(doc.id) ? doc : null;
}

/**
 * A record that is still the version `etag` names, for an action that decides
 * from what it holds. `check` sees it before the version is compared, so a
 * second press on a record already done is told so, not told to reload.
 */
export async function readRecordAt(store, id, etag, check = () => {}) {
  const record = await readRecord(store, id);
  if (!record) throw new TrackerNotFoundError();
  check(record);
  if (record._etag !== etag) throw new TrackerConflictError();
  return record;
}

/** The list's columns: never the sparks, notes, content ticks or change log. */
const SUMMARY_SELECT = [
  ...SUMMARY_FIELDS.map((f) => `c.${f}`),
  'c.study.targetDate AS studyTargetDate',
  'c.study.lastStudiedAt AS studyLastStudiedAt',
  'c._etag',
].join(', ');

/**
 * The list query for the filters asked for. Only values from the fixed lists
 * reach it, and always as parameters.
 */
export function listQuery({ status = null, kind = null } = {}) {
  const where = [];
  const params = [];
  if (status) {
    where.push('c.status = @status');
    params.push({ name: '@status', value: status });
  }
  if (kind) {
    where.push('c.kind = @kind');
    params.push({ name: '@kind', value: kind });
  }
  const filter = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  return { query: `SELECT ${SUMMARY_SELECT} FROM c${filter}`, params };
}

/**
 * One page of list rows, and the token for the next page (null on the last).
 * A token Cosmos no longer accepts is the caller's to restart.
 */
export async function listRecordPage(store, { status, kind, limit, continuationToken = null } = {}) {
  const size = Math.min(Math.max(Math.trunc(Number(limit)) || LIST_PAGE_DEFAULT, 1), LIST_PAGE_MAX);
  const { query, params } = listQuery({ status, kind });
  let page;
  try {
    page = await store.queryDocsPage(CONTAINER, query, params, {
      maxItemCount: size,
      continuationToken: continuationToken || undefined,
    });
  } catch (error) {
    if (continuationToken && (error?.code ?? error?.statusCode) === 400) throw new TrackerCursorError();
    throw error;
  }
  const rows = Array.isArray(page?.resources) ? page.resources : [];
  return { docs: rows.filter((row) => isRecordId(row?.id)), continuationToken: page?.continuationToken || null };
}

/** The fields a deadline is worked out from, and the name and exam code it is told by. */
const OPEN_QUERY = `SELECT TOP ${OPEN_READ_MAX} c.id, c.kind, c.name, c.examCode, c.status, c.vouchers, c.dates, c.exam, c.certificationId, c._etag FROM c WHERE ARRAY_CONTAINS(@open, c.status) ORDER BY c._ts DESC`;

/** The open records, deadline fields only, at most OPEN_READ_MAX, the last changed first. */
export async function listOpenRecords(store) {
  const rows = await store.queryDocs(CONTAINER, OPEN_QUERY, [{ name: '@open', value: [...OPEN_STATUSES] }]);
  return (Array.isArray(rows) ? rows : []).filter((row) => isRecordId(row?.id));
}

const PASSED_QUERY = `SELECT TOP ${OPEN_READ_MAX} c.id, c.kind, c.name, c.examCode, c.status, c.dates, c.exam, c.certificationId FROM c WHERE c.status = 'passed' AND c.dates.examDate >= @fromDay AND c.dates.examDate < @toDay`;

/** The passed records whose exam was in the window: the Calendar keeps showing an exam that was sat. */
export async function listPassedExams(store, params) {
  const rows = await store.queryDocs(CONTAINER, PASSED_QUERY, params);
  return (Array.isArray(rows) ? rows : []).filter((row) => isRecordId(row?.id) && row.status === 'passed');
}

const TAKEN_QUERY = `SELECT TOP ${OPEN_READ_MAX} c.id, c.exam, c.voucherPlanIds FROM c WHERE IS_STRING(c.exam.planId) OR IS_ARRAY(c.voucherPlanIds)`;

/**
 * The exams and vouchers of the old list on Certifications that a record took
 * over, as their id there to the record's id, whatever the record's status. Empty while the container does not exist.
 */
export async function takenOverPlans(store) {
  let rows;
  try {
    rows = await store.queryDocs(CONTAINER, TAKEN_QUERY, []);
  } catch (error) {
    if (isMissing(error)) return new Map();
    throw error;
  }
  return new Map(
    (Array.isArray(rows) ? rows : [])
      .filter((row) => isRecordId(row?.id))
      .flatMap((row) =>
        [row.exam?.planId, ...(row.exam?.earlierPlanIds ?? []), ...(row.voucherPlanIds ?? [])]
          .filter((planId) => typeof planId === 'string')
          .map((planId) => [planId, row.id])
      )
  );
}

/** Create a new record; an id already in use is a conflict (it never is: the id is a fresh UUID). */
export async function createRecord(store, doc) {
  try {
    const stored = await store.createDoc(CONTAINER, doc);
    return stored ?? doc;
  } catch (error) {
    if (isAlreadyExists(error)) throw new TrackerConflictError();
    throw error;
  }
}

/** Replace a record if it is still the version `etag` names. */
export async function replaceRecord(store, doc, etag) {
  try {
    const stored = await store.replaceDocIfMatch(CONTAINER, { ...withoutSystemFields(doc), _etag: etag });
    return stored ?? doc;
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || isMissing(error)) throw new TrackerConflictError();
    throw error;
  }
}

/** Delete a record if it is still the version `etag` names. */
export async function deleteRecord(store, id, etag) {
  try {
    await store.deleteDocIfMatch(CONTAINER, id, etag, id);
  } catch (error) {
    if (isMissing(error)) throw new TrackerNotFoundError();
    if (isLostWriteRace(error)) throw new TrackerConflictError();
    throw error;
  }
}

/**
 * Apply `change` to a record and write it back under the ETag it was read
 * at, reading again after a lost race. `change(doc)` gets the stored record
 * and returns `{ doc, result }`, with `doc` null when nothing changes; it
 * must be pure, because it runs again on a fresh read. A change that refuses
 * throws an AuthoredError, which leaves the record alone.
 *
 * @returns {Promise<{ doc: object, result: unknown, changed: boolean }>}
 */
export async function changeRecord(store, id, change) {
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const current = await readRecord(store, id);
    if (!current) throw new TrackerNotFoundError();
    const { doc: next, result } = change(current);
    // Nothing to change: no write, so the version stamp an open form holds stays good.
    if (!next) return { doc: current, result, changed: false };
    try {
      const stored = await store.replaceDocIfMatch(CONTAINER, { ...withoutSystemFields(next), _etag: current._etag });
      return { doc: stored ?? next, result, changed: true };
    } catch (error) {
      if (isMissing(error)) throw new TrackerNotFoundError();
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new TrackerConflictError();
}
