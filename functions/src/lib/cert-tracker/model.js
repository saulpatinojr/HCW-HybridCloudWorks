/**
 * cert-tracker/model.js: what one stored Cert Tracker record is, and how it
 * is answered (#2436, design section 1).
 *
 * A record is one cycle for one certification: earning it, or one renewal of
 * it. Its id is `cert_tracker_<uuid>`, made by the server.
 *
 * VERSIONS. A record starts at version 1. A write that changes at least one
 * field adds one to the version and appends a change-log line naming the
 * fields that changed (names only, never their values), as the Session
 * Catalog does. A save that changes nothing writes nothing. The newest
 * MAX_CHANGE_LOG lines are kept.
 *
 * NOTHING HERE IS PUBLIC. No public route, snapshot or export reads the
 * `cert_tracker` container (no-leak.test.js holds that).
 */
import { storedExam } from './exam-details.js';
import { EDITABLE_FIELDS, SERVER_KEPT_FIELDS } from './fields.js';

export const CONTAINER = 'cert_tracker';
export const ID_PREFIX = 'cert_tracker_';
export const MAX_CHANGE_LOG = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `value` is a record id this code made, and nothing more. */
export const isRecordId = (value) =>
  typeof value === 'string' && value.startsWith(ID_PREFIX) && UUID.test(value.slice(ID_PREFIX.length));

export const recordId = (uuid) => `${ID_PREFIX}${uuid}`;

/**
 * Every stored field a change can be named by, in the order the change log
 * names them. `voucherPlanIds` and `carriedVoucherIds` (which old vouchers were
 * moved here, and what each became, carry-over-vouchers.js) are not answered to the Page and no save may send it.
 */
export const LOGGED_FIELDS = Object.freeze([...EDITABLE_FIELDS, ...SERVER_KEPT_FIELDS, 'voucherPlanIds', 'carriedVoucherIds']);

const actorOf = (user) => user?.oid || user?.sub || null;

/** A field as it reads: a record from before the exam details had none, which is not a change to it. */
const valueOf = (record, name) => (name === 'exam' ? storedExam(record) : record?.[name] ?? null);

/** The names of the stored fields whose values differ, in LOGGED_FIELDS order. */
export function changedFields(before, after) {
  return LOGGED_FIELDS.filter((name) => JSON.stringify(valueOf(before, name)) !== JSON.stringify(valueOf(after, name)));
}

/** The server-kept fields of a new record. */
const EMPTY_KEPT = () => ({ attempts: [], transition: null, previousId: null });

/** A new stored record at version 1. */
export function newRecord({ id, fields, user, nowIso }) {
  return {
    id,
    ...fields,
    ...EMPTY_KEPT(),
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: actorOf(user),
    updatedBy: actorOf(user),
    changeLog: [{ version: 1, at: nowIso, by: actorOf(user), fields: ['created'] }],
  };
}

/** Cosmos's own fields, which a write must not carry back except the etag. */
export function withoutSystemFields(doc) {
  const { _rid, _self, _attachments, _ts, ...kept } = doc;
  return kept;
}

/**
 * The next stored record after `fields` are applied, or null when nothing
 * changes. Used by the save and by every route that changes one part.
 */
export function nextRecord({ current, fields, user, nowIso }) {
  const merged = { ...current, ...fields };
  const changed = changedFields(current, merged);
  if (changed.length === 0) return null;
  const version = (Number(current.version) || 1) + 1;
  const log = Array.isArray(current.changeLog) ? current.changeLog : [];
  return {
    ...merged,
    version,
    updatedAt: nowIso,
    updatedBy: actorOf(user),
    changeLog: [...log, { version, at: nowIso, by: actorOf(user), fields: changed }].slice(-MAX_CHANGE_LOG),
  };
}

const list = (value) => (Array.isArray(value) ? value : []);

/** A record as the Page reads it: every field, its version stamp and change log. */
export function toView(doc, { certification } = {}) {
  return {
    id: doc.id,
    etag: doc._etag ?? null,
    kind: doc.kind ?? 'earn',
    name: doc.name ?? '',
    vendor: doc.vendor ?? '',
    examCode: doc.examCode ?? '',
    notionUrl: doc.notionUrl ?? '',
    vouchers: list(doc.vouchers),
    dates: { courseAccessExpiry: doc.dates?.courseAccessExpiry ?? null, examDate: doc.dates?.examDate ?? null },
    exam: storedExam(doc),
    attempts: list(doc.attempts),
    status: doc.status ?? 'holding',
    study: {
      targetDate: doc.study?.targetDate ?? null,
      lastStudiedAt: doc.study?.lastStudiedAt ?? null,
      domains: list(doc.study?.domains),
      resources: list(doc.study?.resources),
      sparks: list(doc.study?.sparks),
    },
    contentHooks: doc.contentHooks ?? null,
    ambassadorProgramId: doc.ambassadorProgramId ?? null,
    certificationId: doc.certificationId ?? null,
    previousId: doc.previousId ?? null,
    transition: doc.transition ?? null,
    notes: doc.notes ?? '',
    version: doc.version ?? 1,
    createdAt: doc.createdAt ?? null,
    updatedAt: doc.updatedAt ?? null,
    changeLog: list(doc.changeLog),
    // Read live from the Certifications record each time; never stored here.
    certification: certification ?? null,
  };
}

/**
 * The fields one row of the list carries: everything the Queue, Portal
 * checks, Vouchers and Passed tabs show. Never the sparks, the notes, the
 * content ticks or the change log.
 */
export const SUMMARY_FIELDS = Object.freeze([
  'id',
  'kind',
  'name',
  'vendor',
  'examCode',
  'notionUrl',
  'status',
  'vouchers',
  'dates',
  'exam',
  'attempts',
  'certificationId',
  'previousId',
  'ambassadorProgramId',
  'version',
  'updatedAt',
]);

/**
 * One row of the list. `deadline` is the nearest dated deadline, worked out by
 * deadlines.js; `renewalDate` is read live from the linked Certifications record.
 */
export function toSummary(doc, { deadline = null, renewalDate = null } = {}) {
  return {
    id: doc.id,
    etag: doc._etag ?? null,
    kind: doc.kind ?? 'earn',
    name: doc.name ?? '',
    vendor: doc.vendor ?? '',
    examCode: doc.examCode ?? '',
    notionUrl: doc.notionUrl ?? '',
    status: doc.status ?? 'holding',
    vouchers: list(doc.vouchers),
    dates: { courseAccessExpiry: doc.dates?.courseAccessExpiry ?? null, examDate: doc.dates?.examDate ?? null },
    exam: storedExam(doc),
    attemptCount: list(doc.attempts).length,
    study: {
      targetDate: doc.studyTargetDate ?? doc.study?.targetDate ?? null,
      lastStudiedAt: doc.studyLastStudiedAt ?? doc.study?.lastStudiedAt ?? null,
    },
    certificationId: doc.certificationId ?? null,
    previousId: doc.previousId ?? null,
    ambassadorProgramId: doc.ambassadorProgramId ?? null,
    version: doc.version ?? 1,
    updatedAt: doc.updatedAt ?? null,
    renewalDate,
    nearestDeadline: deadline,
  };
}
