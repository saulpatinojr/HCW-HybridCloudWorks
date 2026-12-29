/**
 * session-catalog/handlers.js — the routes behind /admin/session-catalog
 * (#2161). What an entry is: ./model.js.
 *
 *   GET    cms/session-catalog         the list (no long text)
 *   POST   cms/session-catalog         a new entry { catalogId, fields }
 *   GET    cms/session-catalog/{id}    one entry, with its change log and etag
 *   PUT    cms/session-catalog/{id}    a save { fields, etag }; a new version when something changed
 *   DELETE cms/session-catalog/{id}    remove { etag }; its sheet PDF too
 *
 * The profile sheet (#2451; design: docs/architecture/session-profiles.md):
 *
 *   PUT    cms/session-catalog/{id}/profile  save the profile { profile, etag }
 *   PUT    cms/session-catalog/{id}/sheet    upload or replace the PDF { name, contentBase64, etag }
 *   GET    cms/session-catalog/{id}/sheet    the PDF, as a download
 *   DELETE cms/session-catalog/{id}/sheet    remove the PDF { etag }
 *
 * The profile is additive: `profile` is not one of the entry's FIELDS, so the
 * entry's own save carries a stored profile through untouched, and an entry
 * without one is answered exactly as before.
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
import { randomUUID } from 'node:crypto';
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
  nextProfileEntry,
  toSummary,
  toView,
  validateCatalogId,
  validateFields,
  withChange,
} from './model.js';
import { emptyProfile, resolveBasedOn, validateProfile } from './profile.js';
import {
  MAX_SHEET_BYTES,
  MAX_SHEET_REQUEST_BYTES,
  SHEET_CONTAINER,
  SHEET_CONTENT_TYPE,
  buildSheetFile,
  contentDisposition,
  isSheetBlobPath,
  readSheetBytes,
  readSheetName,
  sheetBlobPath,
} from './sheet.js';

/** The whole request: every text field at its limit, escaped, fits well inside this. */
export const MAX_REQUEST_BYTES = 512 * 1024;
export const MAX_LISTED = 500;

/**
 * The list's columns only, never the long text. The last three are the
 * profile's short part (#2451): whether there is one, its year, and the
 * tracker rows' statuses, which the server counts.
 */
export const LIST_QUERY = `SELECT TOP ${MAX_LISTED} c.id, c.title, c.status, c.sessionFormat, c.level, c.durations, c.tracks, c.version, c.updatedAt, IS_DEFINED(c.profile) AS hasProfile, c.profile.yearCreated AS yearCreated, ARRAY(SELECT VALUE r.status FROM r IN c.profile.tracker) AS trackerStatuses FROM c ORDER BY c.updatedAt DESC`;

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

/** One entry by id, or null when there is none. */
async function findEntry(store, id) {
  const [doc] = await store.queryDocs(CONTAINER, ENTRY_QUERY, [{ name: '@id', value: id }], {
    partitionKey: id,
  });
  return doc ?? null;
}

async function readEntry(store, id) {
  const doc = await findEntry(store, id);
  if (!doc) throw new Refusal(404, 'NOT_FOUND', 'No catalog entry has that id.');
  return doc;
}

/** One row per change, from the id, the version, field names and a file's size only. */
const audit = (ctx, action, { user, context, doc, fields = null, extra = null }) =>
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

/** Write `next` under the etag it was read with; a lost race or a delete in between is 412. */
async function replaceUnderEtag(store, next) {
  try {
    return await store.replaceDocIfMatch(CONTAINER, next);
  } catch (error) {
    // 404: deleted between the read and this write.
    if (isLostWriteRace(error) || error?.code === 404) throw CHANGED();
    throw error;
  }
}

/** The stored sheet's blob path, only when it is this entry's own (sheet.js isSheetBlobPath). */
const ownSheetPath = (doc) => {
  const path = doc?.profile?.sheetFile?.blobPath;
  return isSheetBlobPath(path, doc?.id) ? path : null;
};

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
  const stored = await replaceUnderEtag(ctx.store, next);
  const changed = next.changeLog[next.changeLog.length - 1].fields;
  await audit(ctx, 'session_catalog_updated', { user, context, doc: next, fields: changed });
  return reply(200, { ok: true, unchanged: false, item: toView(stored ?? next) });
}

async function remove(ctx, request, context, user) {
  const id = readId(request);
  const etag = readEtag(await readBody(request));
  const current = await readEntry(ctx.store, id);
  if (current._etag !== etag) throw CHANGED();
  // The sheet goes first, as in the Doc Vault: a failure part-way leaves an
  // entry whose download answers 404, never bytes that nothing names.
  const sheetPath = ownSheetPath(current);
  if (sheetPath) await ctx.blobs.deleteBlob(SHEET_CONTAINER, sheetPath);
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

// ── the profile sheet (#2451) ──────────────────────────────────────────────

const SHEET_REFUSALS = Object.freeze({
  TOO_LARGE: () =>
    new Refusal(413, 'SHEET_TOO_LARGE', `A session sheet can be at most ${MAX_SHEET_BYTES / (1024 * 1024)} MB.`),
  EMPTY: () => new Refusal(400, 'EMPTY_FILE', 'The file is empty.'),
  NOT_A_PDF: () => new Refusal(415, 'NOT_A_PDF', 'The file is not a PDF, whatever its name says.'),
});

const NO_SHEET = () => new Refusal(404, 'SHEET_NOT_FOUND', 'This entry has no session sheet stored.');

/** PUT cms/session-catalog/{id}/profile — { profile, etag }. */
async function saveProfile(ctx, request, context, user) {
  const id = readId(request);
  const body = await readBody(request);
  const etag = readEtag(body);
  const nowIso = ctx.now().toISOString();
  const checked = validateProfile(body.profile, { nowIso, selfId: id, slugPattern: SLUG_PATTERN });
  const current = await readEntry(ctx.store, id);
  if (current._etag !== etag) throw CHANGED();
  const basedOn = await resolveBasedOn({
    basedOnId: checked.basedOnId,
    current: current.profile?.basedOn ?? null,
    selfId: id,
    readEntry: (otherId) => findEntry(ctx.store, otherId),
    nowIso,
  });
  // The sheet's details are the sheet routes' alone; a save keeps them as stored.
  const profile = {
    yearCreated: checked.yearCreated,
    sheetVersion: checked.sheetVersion,
    basedOn,
    checklist: checked.checklist,
    tracker: checked.tracker,
    sheetFile: current.profile?.sheetFile ?? null,
  };
  const next = nextProfileEntry({ current, profile, user, nowIso });
  if (!next) return reply(200, { ok: true, unchanged: true, item: toView(current) });
  const stored = await replaceUnderEtag(ctx.store, next);
  await audit(ctx, 'session_catalog_profile_updated', { user, context, doc: next, fields: ['profile'] });
  return reply(200, { ok: true, unchanged: false, item: toView(stored ?? next) });
}

/** The uploaded sheet, checked: its name, then its bytes. */
async function readUploadedSheet(request) {
  const read = await readJsonBodyWithin(request, MAX_SHEET_REQUEST_BYTES);
  if (read.tooLarge) throw SHEET_REFUSALS.TOO_LARGE();
  const body = read.body && typeof read.body === 'object' ? read.body : {};
  const named = readSheetName(body.name);
  if (named.error) throw new Refusal(400, 'BAD_FILENAME', named.error);
  const file = readSheetBytes(body.contentBase64);
  if (file.refusal) throw SHEET_REFUSALS[file.refusal]();
  return { name: named.name, bytes: file.bytes, sha256: file.sha256, etag: readEtag(body) };
}

/**
 * PUT cms/session-catalog/{id}/sheet — { name, contentBase64, etag }. The
 * etag is checked first, then the new blob is written, then the entry is
 * saved under that etag, then the old blob is removed. A failed entry save
 * removes the new blob again; a failed removal of the old blob leaves it, and
 * the audit row says so (oldSheetLeft).
 */
async function uploadSheet(ctx, request, context, user) {
  const id = readId(request);
  const file = await readUploadedSheet(request);
  const current = await readEntry(ctx.store, id);
  if (current._etag !== file.etag) throw CHANGED();
  const nowIso = ctx.now().toISOString();
  const blobPath = sheetBlobPath(id, ctx.uuid());
  await ctx.blobs.uploadBlob(SHEET_CONTAINER, blobPath, file.bytes, SHEET_CONTENT_TYPE, { overwrite: false });
  const sheetFile = buildSheetFile({ name: file.name, bytes: file.bytes.length, sha256: file.sha256, blobPath, nowIso });
  const profile = { ...(current.profile ?? emptyProfile()), sheetFile };
  const next = withChange({ current, patch: { profile }, changed: ['profile'], user, nowIso });
  let stored;
  try {
    stored = await replaceUnderEtag(ctx.store, next);
  } catch (error) {
    await ctx.blobs.deleteBlob(SHEET_CONTAINER, blobPath).catch(() => {});
    throw error;
  }
  const oldPath = ownSheetPath(current);
  let oldSheetLeft = false;
  if (oldPath) {
    oldSheetLeft = await ctx.blobs.deleteBlob(SHEET_CONTAINER, oldPath).then(
      () => false,
      () => true
    );
  }
  await audit(ctx, 'session_catalog_sheet_stored', {
    user,
    context,
    doc: next,
    fields: ['profile'],
    extra: { bytes: file.bytes.length, replaced: Boolean(oldPath), ...(oldSheetLeft ? { oldSheetLeft: true } : {}) },
  });
  return reply(200, { ok: true, item: toView(stored ?? next) });
}

/** GET cms/session-catalog/{id}/sheet — the PDF, as a download. */
async function downloadSheet(ctx, request, context, user) {
  const id = readId(request);
  const doc = await readEntry(ctx.store, id);
  const path = ownSheetPath(doc);
  if (!path) throw NO_SHEET();
  const blob = await ctx.blobs.readBlobForDelivery(SHEET_CONTAINER, path);
  if (!blob) throw NO_SHEET();
  // A read of a private file is recorded: who and when, never what.
  await audit(ctx, 'session_catalog_sheet_read', { user, context, doc, extra: { bytes: blob.body.length } });
  return {
    status: 200,
    headers: {
      'Content-Type': SHEET_CONTENT_TYPE,
      'Content-Disposition': contentDisposition(doc.profile.sheetFile.name || 'session-sheet.pdf'),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
    body: blob.body,
  };
}

/**
 * DELETE cms/session-catalog/{id}/sheet — { etag }. The etag is checked
 * first, then the blob is removed, then the entry is saved without it.
 */
async function removeSheet(ctx, request, context, user) {
  const id = readId(request);
  const etag = readEtag(await readBody(request));
  const current = await readEntry(ctx.store, id);
  if (current._etag !== etag) throw CHANGED();
  if (!current.profile?.sheetFile) throw NO_SHEET();
  const path = ownSheetPath(current);
  if (path) await ctx.blobs.deleteBlob(SHEET_CONTAINER, path);
  const nowIso = ctx.now().toISOString();
  const profile = { ...current.profile, sheetFile: null };
  const next = withChange({ current, patch: { profile }, changed: ['profile'], user, nowIso });
  const stored = await replaceUnderEtag(ctx.store, next);
  await audit(ctx, 'session_catalog_sheet_removed', {
    user,
    context,
    doc: next,
    fields: ['profile'],
    extra: { bytes: Number(current.profile.sheetFile.bytes) || 0 },
  });
  return reply(200, { ok: true, item: toView(stored ?? next) });
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {{ queryDocs: Function, createDoc: Function, replaceDocIfMatch: Function, deleteDocIfMatch: Function, upsertDoc: Function }} deps.store
 * @param {{ uploadBlob: Function, readBlobForDelivery: Function, deleteBlob: Function }} [deps.blobs]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 */
export function createSessionCatalogHandlers({ guard, store, blobs, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { guard, store, blobs, now, uuid };
  return {
    list: guarded(ctx, 'list the session catalog', () => list(ctx)),
    get: guarded(ctx, 'read the catalog entry', (request) => get(ctx, request)),
    create: guarded(ctx, 'save the catalog entry', (r, c, u) => create(ctx, r, c, u)),
    update: guarded(ctx, 'save the catalog entry', (r, c, u) => update(ctx, r, c, u)),
    remove: guarded(ctx, 'delete the catalog entry', (r, c, u) => remove(ctx, r, c, u)),
    saveProfile: guarded(ctx, 'save the session profile', (r, c, u) => saveProfile(ctx, r, c, u)),
    uploadSheet: guarded(ctx, 'store the session sheet', (r, c, u) => uploadSheet(ctx, r, c, u)),
    downloadSheet: guarded(ctx, 'read the session sheet', (r, c, u) => downloadSheet(ctx, r, c, u)),
    removeSheet: guarded(ctx, 'remove the session sheet', (r, c, u) => removeSheet(ctx, r, c, u)),
  };
}
