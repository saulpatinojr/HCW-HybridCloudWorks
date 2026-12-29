/**
 * cert-tracker/handlers.js: the routes behind the Cert Tracker Page (#2436,
 * design section 2). What a record is: ./model.js and ./fields.js.
 *
 *   GET    cms/cert-tracker                                     one page of rows, nearest deadline first
 *   POST   cms/cert-tracker                                     a new record { fields }
 *   GET    cms/cert-tracker/deadlines                           the Dashboard box's answer
 *   GET    cms/cert-tracker/{id}                                one record, with the live Certifications block
 *   PUT    cms/cert-tracker/{id}                                a save { fields, etag }
 *   DELETE cms/cert-tracker/{id}                                remove { etag }
 *   POST   cms/cert-tracker/{id}/sparks                         add one study spark { spark }
 *   DELETE cms/cert-tracker/{id}/sparks/{sparkId}               remove one spark
 *   POST   cms/cert-tracker/{id}/vouchers/{voucherId}/checked   **Checked today** { nextCheck? }
 *
 * The pass and fail actions are T4a and are not here yet.
 *
 * Every route, reads included, asks for TRACKER_ROLE (the owner's own). None
 * is public, and no agent key reaches any (no row in
 * agent-content/admin-access.js).
 *
 * WHAT NEVER LEAVES A RECORD. Audit rows carry the record's id, its version
 * and the names of the fields changed; log lines carry an error code. Neither
 * carries a name, a date, a folder or a hint. Every answer says
 * `Cache-Control: private, no-store`.
 */
import { randomUUID } from 'node:crypto';

import { isNotProvisioned } from '../ambassador/steps.js';
import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { compareRows, deadlinesAnswer, nearestDeadline, portalChecksDue, todayIn } from './deadlines.js';
import { TrackerValidationError, VOUCHER_ID, addDays, isDay, validateFields, validateSpark } from './fields.js';
import { KINDS, LIMITS, OPEN_STATUSES, PORTAL_CHECK_STEP_DAYS, STATUSES, TRACKER_ROLE } from './lists.js';
import { readLiveCertification, readRenewalDates } from './live-certification.js';
import { CONTAINER, isRecordId, newRecord, nextRecord, recordId, toSummary, toView } from './model.js';
import {
  TrackerNotFoundError,
  changeRecord,
  createRecord,
  deleteRecord,
  listOpenRecords,
  listRecordPage,
  readRecord,
  replaceRecord,
} from './store.js';

/**
 * The largest request. A record with every list full fits, as long as the
 * save leaves the sparks out, which it may (fields.js): 500 sparks sent back
 * would pass this, so the Page (T3) does not send them.
 */
export const MAX_REQUEST_BYTES = 256 * 1024;

export const AUDIT_ACTIONS = Object.freeze({
  created: 'cert_tracker_created',
  updated: 'cert_tracker_updated',
  deleted: 'cert_tracker_deleted',
  sparkAdded: 'cert_tracker_spark_added',
  sparkRemoved: 'cert_tracker_spark_removed',
  portalChecked: 'cert_tracker_portal_checked',
});

const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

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

const NOT_PROVISIONED = {
  ok: false,
  code: 'NOT_PROVISIONED',
  error: 'The Cert Tracker store is not set up yet. It is created by the next infrastructure run.',
};

/** A refusal this code wrote answers as itself; anything else is the fixed failure sentence. */
function answerFor(error, context, what, request) {
  if (error instanceof Refusal) return error.response;
  if (isNotProvisioned(error)) return reply(503, NOT_PROVISIONED);
  if (isAuthoredError(error) && Number.isInteger(error.status) && error.status < 500) {
    return reply(error.status, {
      ok: false,
      code: error.code || 'INVALID',
      error: authoredMessage(error, `Could not ${what}.`),
    });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new Refusal(413, 'TOO_LARGE', 'The request is too large to be a tracker record.');
  const body = read.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Refusal(400, 'INVALID', 'The request must be a set of fields.');
  }
  return body;
}

const readEtag = (body) => {
  const { etag } = body;
  if (typeof etag !== 'string' || !etag || etag.length > 200) {
    throw new Refusal(400, 'ETAG_REQUIRED', 'Reload the record and try again.');
  }
  return etag;
};

const idOf = (request) => {
  const id = String(request.params?.id || '');
  if (!isRecordId(id)) throw new TrackerNotFoundError();
  return id;
};

const SPARK_ID = /^s_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const partIdOf = (request, name, pattern, what) => {
  const id = String(request.params?.[name] || '');
  if (!pattern.test(id)) throw new Refusal(404, 'NOT_FOUND', `That ${what} is not on this record. Reload it.`);
  return id;
};

/** A query value, from the Functions request's URLSearchParams or a plain object. */
const queryValue = (request, name) => {
  const query = request?.query;
  const value = typeof query?.get === 'function' ? query.get(name) : query?.[name];
  return typeof value === 'string' && value ? value : null;
};

const oneOfQuery = (request, name, allowed) => {
  const value = queryValue(request, name);
  if (value === null) return null;
  if (!allowed.includes(value)) throw new Refusal(400, 'INVALID', `${name} must be one of: ${allowed.join(', ')}.`);
  return value;
};

/** One row per change, from the id, the version and field names only. */
const audit = (ctx, action, { user, context, doc, fields = null }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: { recordId: doc.id, version: doc.version ?? null, ...(fields ? { fields } : {}) },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

const lastLoggedFields = (doc) => doc.changeLog?.[doc.changeLog.length - 1]?.fields ?? null;

function guarded(ctx, what, work) {
  return async (request, context) => {
    const auth = await ctx.guard.requireRole(request, TRACKER_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
}

const today = (ctx) => todayIn(ctx.now());
const nowIso = (ctx) => ctx.now().toISOString();

/** The renewal days of the renewal rows' linked Certifications records. */
const renewalDatesFor = (ctx, rows) =>
  readRenewalDates(
    ctx.store,
    rows.filter((r) => r.kind === 'renewal' && r.certificationId).map((r) => r.certificationId)
  );

// ── the routes ─────────────────────────────────────────────────────────────

async function list(ctx, request) {
  const status = oneOfQuery(request, 'status', STATUSES);
  const kind = oneOfQuery(request, 'kind', KINDS);
  const page = await listRecordPage(ctx.store, {
    status,
    kind,
    limit: queryValue(request, 'limit'),
    continuationToken: queryValue(request, 'continuationToken'),
  });
  const day = today(ctx);
  const renewalDates = await renewalDatesFor(ctx, page.docs);
  // Sorted within the page: the owner's records are few, and a page holds up to 200.
  const items = page.docs
    .map((doc) => {
      // Only an open record raises deadlines; a passed or closed one sorts after them, quietly.
      const open = OPEN_STATUSES.includes(doc.status);
      const renewalDate = doc.certificationId ? renewalDates.get(doc.certificationId) ?? null : null;
      const deadline = open ? nearestDeadline(doc, { today: day, renewalDate }) : null;
      const row = toSummary(doc, { deadline });
      return { ...row, hasPortalCheck: open && row.vouchers.some((v) => v.status === 'live' && v.portalCheckDate) };
    })
    .sort(compareRows);
  return reply(200, { ok: true, today: day, items, total: items.length, continuationToken: page.continuationToken });
}

async function deadlines(ctx) {
  const records = await listOpenRecords(ctx.store);
  const renewalDates = await renewalDatesFor(ctx, records);
  return reply(200, { ok: true, ...deadlinesAnswer(records, { today: today(ctx), renewalDates }) });
}

async function viewOf(ctx, doc) {
  const certification = await readLiveCertification(ctx.store, doc.certificationId);
  return toView(doc, { certification });
}

async function get(ctx, request) {
  const doc = await readRecord(ctx.store, idOf(request));
  if (!doc) throw new TrackerNotFoundError();
  return reply(200, { ok: true, item: await viewOf(ctx, doc) });
}

async function create(ctx, request, context, user) {
  const body = await readBody(request);
  const fields = validateFields(body.fields, { uuid: ctx.uuid });
  const doc = newRecord({ id: recordId(ctx.uuid()), fields, user, nowIso: nowIso(ctx) });
  const stored = await createRecord(ctx.store, doc);
  await audit(ctx, AUDIT_ACTIONS.created, { user, context, doc });
  return reply(201, { ok: true, item: await viewOf(ctx, stored) });
}

async function update(ctx, request, context, user) {
  const id = idOf(request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const current = await readRecord(ctx.store, id);
  if (!current) throw new TrackerNotFoundError();
  if (current._etag !== etag) {
    throw new Refusal(
      409,
      'CONFLICT',
      'This record was changed somewhere else since the page read it, so nothing was saved. Reload it and make the change again.'
    );
  }
  const fields = validateFields(body.fields, { current, uuid: ctx.uuid });
  const next = nextRecord({ current, fields, user, nowIso: nowIso(ctx) });
  if (!next) return reply(200, { ok: true, unchanged: true, item: await viewOf(ctx, current) });
  const stored = await replaceRecord(ctx.store, next, etag);
  await audit(ctx, AUDIT_ACTIONS.updated, { user, context, doc: next, fields: lastLoggedFields(next) });
  return reply(200, { ok: true, unchanged: false, item: await viewOf(ctx, stored) });
}

async function remove(ctx, request, context, user) {
  const id = idOf(request);
  const etag = readEtag(await readBody(request));
  const current = await readRecord(ctx.store, id);
  if (!current) throw new TrackerNotFoundError();
  await deleteRecord(ctx.store, id, etag);
  await audit(ctx, AUDIT_ACTIONS.deleted, { user, context, doc: current });
  return reply(200, { ok: true });
}

/** The record with its study part replaced, as a nextRecord change. */
const withStudy = (ctx, user, current, study) =>
  nextRecord({ current, fields: { study: { ...current.study, ...study } }, user, nowIso: nowIso(ctx) });

async function addSpark(ctx, request, context, user) {
  const id = idOf(request);
  const body = await readBody(request);
  const day = today(ctx);
  // Checked once, before the read: the id stays the same across retries.
  const spark = validateSpark(body.spark ?? {}, { uuid: ctx.uuid, today: day });
  const { doc } = await changeRecord(ctx.store, id, (current) => {
    const sparks = Array.isArray(current.study?.sparks) ? current.study.sparks : [];
    if (sparks.length >= LIMITS.sparks) {
      throw new TrackerValidationError(
        `This record already holds ${LIMITS.sparks} sparks. Remove some, or move them to the Second Brain, before adding another.`
      );
    }
    const last = current.study?.lastStudiedAt ?? null;
    // lastStudiedAt only moves forward.
    const lastStudiedAt = !last || spark.day > last ? spark.day : last;
    return { doc: withStudy(ctx, user, current, { sparks: [...sparks, spark], lastStudiedAt }), result: null };
  });
  await audit(ctx, AUDIT_ACTIONS.sparkAdded, { user, context, doc, fields: ['study'] });
  return reply(201, { ok: true, spark, item: await viewOf(ctx, doc) });
}

async function removeSpark(ctx, request, context, user) {
  const id = idOf(request);
  const sparkId = partIdOf(request, 'sparkId', SPARK_ID, 'spark');
  const { doc, changed } = await changeRecord(ctx.store, id, (current) => {
    const sparks = Array.isArray(current.study?.sparks) ? current.study.sparks : [];
    if (!sparks.some((s) => s.id === sparkId)) return { doc: null, result: null };
    return { doc: withStudy(ctx, user, current, { sparks: sparks.filter((s) => s.id !== sparkId) }), result: null };
  });
  // Removing a spark already gone is the outcome asked for: nothing written, nothing audited.
  if (changed) await audit(ctx, AUDIT_ACTIONS.sparkRemoved, { user, context, doc, fields: ['study'] });
  return reply(200, { ok: true, removed: changed, item: await viewOf(ctx, doc) });
}

async function portalChecked(ctx, request, context, user) {
  const id = idOf(request);
  const voucherId = partIdOf(request, 'voucherId', VOUCHER_ID, 'voucher');
  const body = await readBody(request);
  const day = today(ctx);
  let nextCheck = addDays(day, PORTAL_CHECK_STEP_DAYS);
  if (body.nextCheck !== undefined && body.nextCheck !== null && body.nextCheck !== '') {
    if (!isDay(body.nextCheck)) throw new Refusal(400, 'INVALID', 'The next check must be a calendar day written YYYY-MM-DD.');
    if (body.nextCheck <= day) throw new Refusal(400, 'INVALID', 'The next check must be after today.');
    nextCheck = body.nextCheck;
  }
  const { doc, changed } = await changeRecord(ctx.store, id, (current) => {
    const vouchers = Array.isArray(current.vouchers) ? current.vouchers : [];
    const voucher = vouchers.find((v) => v.id === voucherId);
    if (!voucher) throw new Refusal(404, 'NOT_FOUND', 'That voucher is not on this record. Reload it.');
    if (voucher.status !== 'live') {
      throw new TrackerValidationError('Only a live voucher has portal checks. This one is used or expired.');
    }
    const next = vouchers.map((v) => (v.id === voucherId ? { ...v, portalCheckedAt: day, portalCheckDate: nextCheck } : v));
    return { doc: nextRecord({ current, fields: { vouchers: next }, user, nowIso: nowIso(ctx) }), result: null };
  });
  // A second press the same day changes nothing: nothing written, nothing audited.
  if (changed) await audit(ctx, AUDIT_ACTIONS.portalChecked, { user, context, doc, fields: ['vouchers'] });
  return reply(200, {
    ok: true,
    portalChecksDue: portalChecksDue(doc, { today: day }).length,
    item: await viewOf(ctx, doc),
  });
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, queryDocsPage: Function, readDoc: Function, createDoc: Function, replaceDocIfMatch: Function, deleteDocIfMatch: Function, upsertDoc: Function }} deps.store
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createCertTrackerHandlers({ guard, store, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { guard, store, now, uuid };
  return {
    list: guarded(ctx, 'list the tracker records', (r) => list(ctx, r)),
    deadlines: guarded(ctx, 'read the tracker deadlines', () => deadlines(ctx)),
    get: guarded(ctx, 'read the tracker record', (r) => get(ctx, r)),
    create: guarded(ctx, 'save the tracker record', (r, c, u) => create(ctx, r, c, u)),
    update: guarded(ctx, 'save the tracker record', (r, c, u) => update(ctx, r, c, u)),
    remove: guarded(ctx, 'delete the tracker record', (r, c, u) => remove(ctx, r, c, u)),
    addSpark: guarded(ctx, 'add the study spark', (r, c, u) => addSpark(ctx, r, c, u)),
    removeSpark: guarded(ctx, 'remove the study spark', (r, c, u) => removeSpark(ctx, r, c, u)),
    portalChecked: guarded(ctx, 'record the portal check', (r, c, u) => portalChecked(ctx, r, c, u)),
  };
}
