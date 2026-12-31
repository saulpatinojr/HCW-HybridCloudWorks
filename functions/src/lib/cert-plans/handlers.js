/**
 * cert-plans/handlers.js: the routes behind the Dates tab of the
 * Certifications page, where the owner keeps exam dates and vouchers.
 *
 *   GET    cms/cert-plans                          both lists
 *   POST   cms/cert-plans/{type}                   a new one { fields }
 *   PUT    cms/cert-plans/{type}/{id}              save { fields, etag }
 *   DELETE cms/cert-plans/{type}/{id}              remove { etag }
 *
 * `{type}` is `exams` or `vouchers`.
 *
 * OWNER ONLY, reads included, and never an agent key (none of these is in
 * agent-content/admin-access.js). An audit row carries the id and the names
 * of the fields a save changed, never a value; a failure is logged by its
 * code; every answer says `Cache-Control: private, no-store`.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { takenOverExams } from '../cert-tracker/store.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { CERT_PLANS_ROLE, PlanValidationError, parseExam, parseVoucher, storedExam, storedVoucher } from './fields.js';
import { DOC_TYPES, PlanNotFoundError, createPlan, deletePlan, listPlans, readPlan, replacePlan } from './store.js';

export const MAX_REQUEST_BYTES = 16 * 1024;

const KINDS = Object.freeze({
  exams: { parse: parseExam, present: storedExam },
  vouchers: { parse: parseVoucher, present: storedVoucher },
});

const NO_STORE = 'private, no-store';
const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE },
  body: JSON.stringify(body),
});
const withNoStore = (answer) => ({ ...answer, headers: { ...answer.headers, 'Cache-Control': NO_STORE } });

function answerFor(error, context, what, request) {
  if (isAuthoredError(error) && Number.isInteger(error.status) && error.status < 500) {
    return reply(error.status, { ok: false, code: error.code, error: authoredMessage(error, `Could not ${what}.`) });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new PlanValidationError('That is too large to be an exam or a voucher.');
  return read.body && typeof read.body === 'object' ? read.body : {};
}

function readEtag(body) {
  if (typeof body.etag !== 'string' || !body.etag || body.etag.length > 200) {
    throw new PlanValidationError('Reload the page and try again.');
  }
  return body.etag;
}

function typeOf(request) {
  const type = String(request.params?.type || '');
  if (!Object.hasOwn(KINDS, type)) throw new PlanNotFoundError();
  return type;
}

async function stored(ctx, request) {
  const type = typeOf(request);
  const doc = await readPlan(ctx.store, type, String(request.params?.id || ''));
  if (!doc) throw new PlanNotFoundError();
  return { type, doc };
}

/** One record as the page is sent it. */
const present = (type, doc) => ({ id: doc.id, ...KINDS[type].present(doc), etag: typeof doc._etag === 'string' ? doc._etag : null });

/** An exam may name only a voucher that is there; it need not be unused, since a bundle pays for several. */
async function checkVoucher(ctx, type, fields) {
  if (type !== 'exams' || !fields.voucherId) return;
  if (!(await readPlan(ctx.store, 'vouchers', fields.voucherId))) {
    throw new PlanValidationError('That voucher is no longer there. Pick another or none.');
  }
}

const audit = (ctx, action, { user, context, type, id, fields }) =>
  recordMutationAudit(ctx.store, {
    action: `${DOC_TYPES[type]}_${action}`,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `admin_config:${id}`,
    details: { id, ...(fields ? { fields } : {}) },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

async function list(ctx) {
  const [exams, vouchers, taken] = await Promise.all([
    ...Object.keys(KINDS).map((type) => listPlans(ctx.store, type)),
    takenOverExams(ctx.store),
  ]);
  return reply(200, {
    ok: true,
    // `trackerId`: the Cert tracker's record that took the exam over, whose hours the Calendar shows.
    exams: exams.map((doc) => ({ ...present('exams', doc), trackerId: taken.get(doc.id) ?? null })),
    vouchers: vouchers.map((doc) => present('vouchers', doc)),
  });
}

async function create(ctx, request, context, user) {
  const type = typeOf(request);
  const fields = KINDS[type].parse((await readBody(request)).fields);
  await checkVoucher(ctx, type, fields);
  const doc = await createPlan(ctx.store, type, { uuid: ctx.uuid(), fields, at: ctx.now().toISOString() });
  await audit(ctx, 'created', { user, context, type, id: doc.id });
  return reply(201, { ok: true, item: present(type, doc) });
}

async function update(ctx, request, context, user) {
  const { type, doc } = await stored(ctx, request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const fields = KINDS[type].parse(body.fields);
  await checkVoucher(ctx, type, fields);
  const changed = Object.keys(fields).filter((key) => fields[key] !== (doc[key] ?? ''));
  const saved = await replacePlan(ctx.store, type, doc, { fields, etag, at: ctx.now().toISOString() });
  await audit(ctx, 'updated', { user, context, type, id: doc.id, fields: changed });
  return reply(200, { ok: true, item: present(type, saved) });
}

async function remove(ctx, request, context, user) {
  const { type, doc } = await stored(ctx, request);
  await deletePlan(ctx.store, doc.id, readEtag(await readBody(request)));
  await audit(ctx, 'deleted', { user, context, type, id: doc.id });
  return reply(200, { ok: true });
}

/**
 * @param {{ guard: { requireRole: Function }, store: object, now?: () => Date, uuid?: () => string }} deps
 */
export function createCertPlanHandlers({ guard, store, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { store, now, uuid };
  const guarded = (what, work) => async (request, context) => {
    const auth = await guard.requireRole(request, CERT_PLANS_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(ctx, request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
  return {
    list: guarded('read the exam dates and vouchers', list),
    create: guarded('save this', create),
    update: guarded('save this', update),
    remove: guarded('delete this', remove),
  };
}
