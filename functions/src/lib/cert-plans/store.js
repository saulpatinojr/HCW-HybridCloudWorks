/**
 * cert-plans/store.js: where the exam dates and vouchers of the old list on
 * Certifications are kept. READ ONLY: the Cert tracker takes them over
 * (lib/cert-tracker/carry-over.js), and these documents stay as a safety copy.
 *
 * One small document each, in `admin_config` under the constant partition the
 * other admin settings use, and in the private backup. An id is
 * `cert_exam_<uuid>` or `cert_voucher_<uuid>`.
 */
import { PER_SOURCE_LIMIT, dayParams } from '../calendar/items.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

export const CONTAINER = 'admin_config';
export const DOC_TYPES = Object.freeze({ exams: 'cert_exam', vouchers: 'cert_voucher' });
/** The most of either kind the page lists; the owner has a handful. */
export const LIST_MAX = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `id` is one made for `type`, and nothing more. */
export function isPlanId(type, id) {
  const prefix = `${DOC_TYPES[type]}_`;
  return typeof id === 'string' && id.startsWith(prefix) && UUID.test(id.slice(prefix.length));
}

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
