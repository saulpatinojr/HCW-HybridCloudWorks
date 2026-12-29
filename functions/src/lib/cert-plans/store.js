/**
 * cert-plans/store.js: where the owner's exam dates and vouchers are kept.
 *
 * ONE SMALL DOCUMENT EACH, in `admin_config` under the constant partition the
 * other admin settings use (as the Community Days notes are), so there is no
 * new container and nothing to provision, and they are in the private backup.
 * An id is `cert_exam_<uuid>` or `cert_voucher_<uuid>`. They are not fields
 * of a certification: those are published in part and an agent key can read
 * them, and these are the owner's own.
 *
 * FOR NOW. The Certification Tracker (docs/architecture/cert-tracker.md) will
 * keep exam dates and vouchers inside its own records. When it is built it
 * takes these over, and this folder goes.
 *
 * A save or a delete goes through only if the document is still the version
 * the page read (its ETag, the version stamp Cosmos gives each document);
 * otherwise the answer is 409 and nothing is written.
 */
import { PER_SOURCE_LIMIT, dayParams } from '../calendar/items.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';

export const CONTAINER = 'admin_config';
export const DOC_TYPES = Object.freeze({ exams: 'cert_exam', vouchers: 'cert_voucher' });
/** The most of either kind the page lists; the owner has a handful. */
export const LIST_MAX = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const planId = (type, uuid) => `${DOC_TYPES[type]}_${uuid}`;

/** True when `id` is one this code made for `type`, and nothing more. */
export function isPlanId(type, id) {
  const prefix = `${DOC_TYPES[type]}_`;
  return typeof id === 'string' && id.startsWith(prefix) && UUID.test(id.slice(prefix.length));
}

export class PlanNotFoundError extends AuthoredError {
  constructor() {
    super('That is no longer there. Reload the page to see the current list.', { code: 'NOT_FOUND', status: 404 });
  }
}

export class PlanConflictError extends AuthoredError {
  constructor() {
    super('This was changed somewhere else since the page read it, so nothing was saved. Reload the page and make the change again.', {
      code: 'CONFLICT',
      status: 409,
    });
  }
}

const isMissing = (error) => (error?.code ?? error?.statusCode) === 404;
const typeParams = (type) => [
  { name: '@scope', value: ADMIN_CONFIG_PARTITION },
  { name: '@type', value: DOC_TYPES[type] },
];
const rowsOf = (rows, type) => (Array.isArray(rows) ? rows : []).filter((row) => row?.docType === DOC_TYPES[type] && isPlanId(type, row.id));

/** Every exam, or every voucher. */
export async function listPlans(store, type) {
  const rows = await store.queryDocs(
    CONTAINER,
    `SELECT TOP ${LIST_MAX} * FROM c WHERE c.configScope = @scope AND c.docType = @type`,
    typeParams(type),
    { partitionKey: ADMIN_CONFIG_PARTITION }
  );
  return rowsOf(rows, type);
}

/** The day a Calendar item of each kind is on, and the fields it is made from. */
const CALENDAR = Object.freeze({
  exams: { day: 'date', fields: 'c.id, c.docType, c.certificationId, c.name, c.date, c.startTime, c.endTime, c.timeZone, c.place, c.voucherId, c.status' },
  vouchers: { day: 'expiresOn', fields: 'c.id, c.docType, c.certificationId, c.name, c.covers, c.expiresOn, c.used' },
});

/** The exams, or the vouchers that run out, on a day of the window. */
export async function listPlansInWindow(store, type, { from, to }) {
  const { day, fields } = CALENDAR[type];
  const rows = await store.queryDocs(
    CONTAINER,
    `SELECT TOP ${PER_SOURCE_LIMIT} ${fields} FROM c WHERE c.configScope = @scope AND c.docType = @type AND IS_STRING(c.${day}) AND c.${day} >= @fromDay AND c.${day} < @toDay`,
    [...typeParams(type), ...dayParams(from, to)],
    { partitionKey: ADMIN_CONFIG_PARTITION }
  );
  return rowsOf(rows, type);
}

/** One document, or null: also null for an id or a document of another kind. */
export async function readPlan(store, type, id) {
  if (!isPlanId(type, id)) return null;
  const doc = await store.readDoc(CONTAINER, id, ADMIN_CONFIG_PARTITION);
  return doc?.docType === DOC_TYPES[type] ? doc : null;
}

const buildDoc = (type, id, fields, stamps) => ({
  id,
  configScope: ADMIN_CONFIG_PARTITION,
  docType: DOC_TYPES[type],
  ...fields,
  ...stamps,
});

export async function createPlan(store, type, { uuid, fields, at }) {
  const doc = buildDoc(type, planId(type, uuid), fields, { createdAt: at, updatedAt: at });
  return (await store.createDoc(CONTAINER, doc)) ?? doc;
}

/** Write `fields` over the stored document, if it is still the version `etag` names. */
export async function replacePlan(store, type, current, { fields, etag, at }) {
  if (current._etag !== etag) throw new PlanConflictError();
  const doc = buildDoc(type, current.id, fields, { createdAt: current.createdAt ?? at, updatedAt: at });
  try {
    return (await store.replaceDocIfMatch(CONTAINER, { ...doc, _etag: etag }, { partitionKey: ADMIN_CONFIG_PARTITION })) ?? doc;
  } catch (error) {
    if (isLostWriteRace(error) || isMissing(error)) throw new PlanConflictError();
    throw error;
  }
}

export async function deletePlan(store, id, etag) {
  try {
    await store.deleteDocIfMatch(CONTAINER, id, etag, ADMIN_CONFIG_PARTITION);
  } catch (error) {
    if (isMissing(error)) throw new PlanNotFoundError();
    if (isLostWriteRace(error)) throw new PlanConflictError();
    throw error;
  }
}
