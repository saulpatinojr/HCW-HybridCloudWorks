/**
 * session-catalog/handlers.js — the routes behind /admin/session-catalog
 * (#2161). What an entry is: ./model.js.
 *
 *   GET    cms/session-catalog         the list (no long text)
 *   POST   cms/session-catalog         a new entry { catalogId, fields }
 *   GET    cms/session-catalog/{id}    one entry, with its change log and etag
 *   PUT    cms/session-catalog/{id}    a save { fields, etag }; a new version when something changed
 *   DELETE cms/session-catalog/{id}    remove { etag }
 *
 * Every route, reads included, asks for CATALOG_ROLE. None is public, and no
 * public route or snapshot reads the container.
 *
 * TWO TABS CANNOT OVERWRITE EACH OTHER. A save and a delete carry the etag
 * (the version stamp Cosmos gives a stored document) of the entry the page
 * opened, and are written only if it is still the stored one; otherwise the
 * answer is 412 CONFLICT and nothing is written.
 *
 * WHAT NEVER LEAVES AN ENTRY. Audit rows, log lines and error answers carry
 * the entry's id, its version and the names of the fields that changed,
 * never a field's value. Every answer says `Cache-Control: private, no-store`.
 */
import { recordMutationAudit } from '../audit.js';
import { isNotProvisioned } from '../ambassador/steps.js';
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import {
  CATALOG_ROLE,
  CONTAINER,
  SLUG_PATTERN,
  newEntry,
  nextEntry,
  toSummary,
  toView,
  validateCatalogId,
  validateFields,
} from './model.js';

/** The whole request: every text field at its limit, escaped, fits well inside this. */
export const MAX_REQUEST_BYTES = 512 * 1024;
export const MAX_LISTED = 500;

export const LIST_QUERY = `SELECT TOP ${MAX_LISTED} c.id, c.title, c.status, c.sessionFormat, c.level, c.durations, c.tracks, c.version, c.updatedAt FROM c ORDER BY c.updatedAt DESC`;

/**
 * One entry by id, as a query scoped to its own partition rather than a
 * point read. The shared readDoc turns every 404 into null, including the
 * 404 Cosmos gives when the container itself is missing, which would make a
 * store that is not set up yet look like "no entry has that id". A query
 * against a missing container throws instead, and answerFor turns that into
 * 503 NOT_PROVISIONED, the same as the list and create routes.
 */
export const ENTRY_QUERY = 'SELECT * FROM c WHERE c.id = @id';

const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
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

const readId = (request) => {
  const id = String(request.params?.id || '');
  if (!SLUG_PATTERN.test(id)) throw new Refusal(400, 'BAD_ID', 'That is not a catalog id.');
  return id;
};

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new Refusal(413, 'TOO_LARGE', 'The entry is too large to save.');
  return read.body;
}

const readEtag = (body) => {
  const { etag } = body;
  if (typeof etag !== 'string' || !etag || etag.length > 200) {
    throw new Refusal(400, 'ETAG_REQUIRED', 'Reload the entry and try again.');
  }
  return etag;
};

const CHANGED = () =>
  new Refusal(
    412,
    'CONFLICT',
    'This entry was changed or deleted somewhere else since you opened it, so nothing was saved. Reload it and try again.'
  );

async function readEntry(store, id) {
  const [doc] = await store.queryDocs(CONTAINER, ENTRY_QUERY, [{ name: '@id', value: id }], {
    partitionKey: id,
  });
  if (!doc) throw new Refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
  return doc;
}

/** One row per change, from the id, the version and field names only. */
const audit = (ctx, action, { user, context, doc, fields = null }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: { catalogId: doc.id, version: doc.version ?? null, ...(fields ? { fields } : {}) },
    now: ctx.now,
    context,
  });

/** A refusal from the shared role check, with the catalog's no-store header added. */
const withNoStore = (answer) => ({
  ...answer,
  headers: { ...(answer.headers || {}), 'Cache-Control': 'private, no-store' },
});

function guarded(ctx, what, work) {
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

async function list(ctx) {
  const rows = await ctx.store.queryDocs(CONTAINER, LIST_QUERY, []);
  // The query is already newest first, so TOP keeps the newest entries; the
  // sort here only guards against a store that ignores ORDER BY.
  const items = rows
    .map(toSummary)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return reply(200, { ok: true, items, total: items.length });
}

async function get(ctx, request) {
  const doc = await readEntry(ctx.store, readId(request));
  return reply(200, { ok: true, item: toView(doc) });
}

async function create(ctx, request, context, user) {
  const body = await readBody(request);
  const catalogId = validateCatalogId(body.catalogId);
  const fields = validateFields(body.fields);
  const doc = newEntry({ catalogId, fields, user, nowIso: ctx.now().toISOString() });
  let stored;
  try {
    stored = await ctx.store.createDoc(CONTAINER, doc);
  } catch (error) {
    if (isAlreadyExists(error)) throw new Refusal(409, 'DUPLICATE', 'An entry with that catalog id already exists.');
    throw error;
  }
  await audit(ctx, 'session_catalog_created', { user, context, doc });
  return reply(201, { ok: true, item: toView(stored ?? doc) });
}

async function update(ctx, request, context, user) {
  const id = readId(request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const fields = validateFields(body.fields);
  const current = await readEntry(ctx.store, id);
  if (current._etag !== etag) throw CHANGED();
  const next = nextEntry({ current, fields, user, nowIso: ctx.now().toISOString() });
  if (!next) return reply(200, { ok: true, unchanged: true, item: toView(current) });
  let stored;
  try {
    stored = await ctx.store.replaceDocIfMatch(CONTAINER, next);
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || error?.code === 404) throw CHANGED();
    throw error;
  }
  const changed = next.changeLog[next.changeLog.length - 1].fields;
  await audit(ctx, 'session_catalog_updated', { user, context, doc: next, fields: changed });
  return reply(200, { ok: true, unchanged: false, item: toView(stored ?? next) });
}

async function remove(ctx, request, context, user) {
  const id = readId(request);
  const etag = readEtag(await readBody(request));
  const current = await readEntry(ctx.store, id);
  if (current._etag !== etag) throw CHANGED();
  try {
    await ctx.store.deleteDocIfMatch(CONTAINER, id, etag, id);
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || error?.code === 404) throw CHANGED();
    throw error;
  }
  await audit(ctx, 'session_catalog_deleted', { user, context, doc: current });
  return reply(200, { ok: true });
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, createDoc: Function, replaceDocIfMatch: Function, deleteDocIfMatch: Function, upsertDoc: Function }} deps.store
 * @param {() => Date} [deps.now]
 */
export function createSessionCatalogHandlers({ guard, store, now = () => new Date() }) {
  const ctx = { guard, store, now };
  return {
    list: guarded(ctx, 'list the session catalog', () => list(ctx)),
    get: guarded(ctx, 'read the catalog entry', (request) => get(ctx, request)),
    create: guarded(ctx, 'save the catalog entry', (r, c, u) => create(ctx, r, c, u)),
    update: guarded(ctx, 'save the catalog entry', (r, c, u) => update(ctx, r, c, u)),
    remove: guarded(ctx, 'delete the catalog entry', (r, c, u) => remove(ctx, r, c, u)),
  };
}
