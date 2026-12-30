/**
 * session-catalog/route-kit.js — what every Session Catalog route shares:
 * the role check, reading a request, finding an entry, writing it under its
 * etag, the audit row, and turning an error into an answer. The routes are
 * in ./handlers.js and ./sheet-routes.js; the rules they keep (who may call,
 * two tabs, what never leaves an entry) are at the top of ./handlers.js.
 */
import { recordMutationAudit } from '../audit.js';
import { isNotProvisioned } from '../ambassador/steps.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { CATALOG_ROLE, CONTAINER, SLUG_PATTERN } from './model.js';
import { isSheetBlobPath } from './sheet.js';

/** The whole request: every text field at its limit, escaped, fits well inside this. */
export const MAX_REQUEST_BYTES = 512 * 1024;

/**
 * One entry by id, as a query scoped to its own partition rather than a
 * point read. The shared readDoc turns every 404 into null, including the
 * 404 Cosmos gives when the container itself is missing, which would make a
 * store that is not set up yet look like "no entry has that id". A query
 * against a missing container throws instead, and answerFor turns that into
 * 503 NOT_PROVISIONED, the same as the list and create routes.
 */
export const ENTRY_QUERY = 'SELECT * FROM c WHERE c.id = @id';

export const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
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
  error: 'The Session Catalog store is not set up yet. It is created by the next infrastructure run.',
};

function answerFor(error, context, what, request) {
  if (error instanceof Refusal) return error.response;
  if (isNotProvisioned(error)) return reply(503, NOT_PROVISIONED);
  if (isAuthoredError(error)) {
    return reply(400, { ok: false, code: 'INVALID', error: authoredMessage(error, `Could not ${what}.`) });
  }
  const answer = errorResponse(context, `Failed to ${what}`, error, 500, request);
  answer.headers['Cache-Control'] = 'private, no-store';
  return answer;
}

export const readId = (request) => {
  const id = String(request.params?.id || '');
  if (!SLUG_PATTERN.test(id)) throw new Refusal(400, 'BAD_ID', 'That is not a catalog id.');
  return id;
};

export async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new Refusal(413, 'TOO_LARGE', 'The entry is too large to save.');
  return read.body;
}

export const readEtag = (body) => {
  const { etag } = body;
  if (typeof etag !== 'string' || !etag || etag.length > 200) {
    throw new Refusal(400, 'ETAG_REQUIRED', 'Reload the entry and try again.');
  }
  return etag;
};

export const CHANGED = () =>
  new Refusal(
    412,
    'CONFLICT',
    'This entry was changed or deleted somewhere else since you opened it, so nothing was saved. Reload it and try again.'
  );

/**
 * The same lost race, found only after the entry's PDF was deleted: the
 * answer must not say that nothing changed.
 */
export const CHANGED_AFTER_PDF_DELETE = () =>
  new Refusal(
    412,
    'CONFLICT',
    'The PDF was deleted, but this entry was changed or deleted somewhere else at the same moment, so nothing else was saved. Reload it to see what it holds now.'
  );

/** One entry by id, or null when there is none. */
export async function findEntry(store, id) {
  const [doc] = await store.queryDocs(CONTAINER, ENTRY_QUERY, [{ name: '@id', value: id }], {
    partitionKey: id,
  });
  return doc ?? null;
}

export async function readEntry(store, id) {
  const doc = await findEntry(store, id);
  if (!doc) throw new Refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
  return doc;
}

/** One row per change, from the id, the version, field names and a file's size only. */
export const audit = (ctx, action, { user, context, doc, fields = null, extra = null }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: {
      catalogId: doc.id,
      version: doc.version ?? null,
      ...(fields ? { fields } : {}),
      ...(extra ?? {}),
    },
    now: ctx.now,
    context,
  });

/**
 * Write `next` under the etag it was read with; a lost race or a delete in
 * between is 412, worded by `changed`.
 */
export async function replaceUnderEtag(store, next, changed = CHANGED) {
  try {
    return await store.replaceDocIfMatch(CONTAINER, next);
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || error?.code === 404) throw changed();
    throw error;
  }
}

/** The stored sheet's blob path, only when it is this entry's own (sheet.js isSheetBlobPath). */
export const ownSheetPath = (doc) => {
  const path = doc?.profile?.sheetFile?.blobPath;
  return isSheetBlobPath(path, doc?.id) ? path : null;
};

/** A refusal from the shared role check, with the catalog's no-store header added. */
const withNoStore = (answer) => ({
  ...answer,
  headers: { ...(answer.headers || {}), 'Cache-Control': 'private, no-store' },
});

export function guarded(ctx, what, work) {
  return async (request, context) => {
    const auth = await ctx.guard.requireRole(request, CATALOG_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
}
