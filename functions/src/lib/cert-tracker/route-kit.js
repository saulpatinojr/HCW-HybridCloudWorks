/**
 * cert-tracker/route-kit.js: what every Cert Tracker route is built from
 * (#2436): the answer with its headers, a refusal, the request's body, version
 * stamp and ids, the audit row, and the owner check around each route. The
 * routes themselves are in handlers.js and result-routes.js.
 */
import { isNotProvisioned } from '../ambassador/steps.js';
import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { todayIn } from './deadlines.js';
import { TRACKER_ROLE } from './lists.js';
import { readLiveCertification } from './live-certification.js';
import { CONTAINER, isRecordId, toView } from './model.js';
import { TrackerNotFoundError } from './store.js';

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
  sparkNoteKept: 'cert_tracker_spark_note_kept',
  portalChecked: 'cert_tracker_portal_checked',
  passed: 'cert_tracker_passed',
  failed: 'cert_tracker_failed',
});

export const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

const withNoStore = (answer) => ({
  ...answer,
  headers: { ...(answer.headers || {}), 'Cache-Control': 'private, no-store' },
});

export class Refusal extends Error {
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

export async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new Refusal(413, 'TOO_LARGE', 'The request is too large to be a tracker record.');
  const body = read.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Refusal(400, 'INVALID', 'The request must be a set of fields.');
  }
  return body;
}

export const readEtag = (body) => {
  const { etag } = body;
  if (typeof etag !== 'string' || !etag || etag.length > 200) {
    throw new Refusal(400, 'ETAG_REQUIRED', 'Reload the record and try again.');
  }
  return etag;
};

export const idOf = (request) => {
  const id = String(request.params?.id || '');
  if (!isRecordId(id)) throw new TrackerNotFoundError();
  return id;
};

export const partIdOf = (request, name, pattern, what) => {
  const id = String(request.params?.[name] || '');
  if (!pattern.test(id)) throw new Refusal(404, 'NOT_FOUND', `That ${what} is not on this record. Reload it.`);
  return id;
};

/** One row per change, from the id, the version and field names only. */
export const audit = (ctx, action, { user, context, doc, fields = null }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: { recordId: doc.id, version: doc.version ?? null, ...(fields ? { fields } : {}) },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

export function guarded(ctx, what, work) {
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

export const lastLoggedFields = (doc) => doc.changeLog?.[doc.changeLog.length - 1]?.fields ?? null;

export const today = (ctx) => todayIn(ctx.now());
export const nowIso = (ctx) => ctx.now().toISOString();

/** A stored record as an answer carries it, with its Certifications record read live. */
export async function viewOf(ctx, doc) {
  const certification = await readLiveCertification(ctx.store, doc.certificationId);
  return toView(doc, { certification });
}
