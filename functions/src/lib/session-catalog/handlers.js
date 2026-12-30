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
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import {
  CONTAINER,
  SLUG_PATTERN,
  newEntry,
  nextEntry,
  nextProfileEntry,
  toSummary,
  toView,
  validateCatalogId,
  validateFields,
} from './model.js';
import { resolveBasedOn, validateProfile } from './profile.js';
import {
  CHANGED,
  CHANGED_AFTER_PDF_DELETE,
  Refusal,
  audit,
  findEntry,
  guarded,
  ownSheetPath,
  readBody,
  readEntry,
  readEtag,
  readId,
  replaceUnderEtag,
  reply,
} from './route-kit.js';
import { SHEET_CONTAINER } from './sheet.js';
import { downloadSheet, removeSheet, uploadSheet } from './sheet-routes.js';

export { ENTRY_QUERY, MAX_REQUEST_BYTES } from './route-kit.js';
export const MAX_LISTED = 500;

/**
 * The list's columns only, never the long text. The last three are the
 * profile's short part (#2451): whether there is one, its year, and the
 * tracker rows' statuses, which the server counts.
 */
export const LIST_QUERY = `SELECT TOP ${MAX_LISTED} c.id, c.title, c.status, c.sessionFormat, c.level, c.durations, c.tracks, c.version, c.updatedAt, IS_DEFINED(c.profile) AS hasProfile, c.profile.yearCreated AS yearCreated, ARRAY(SELECT VALUE r.status FROM r IN c.profile.tracker) AS trackerStatuses FROM c ORDER BY c.updatedAt DESC`;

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
    if (isLostWriteRace(error) || error?.code === 404) throw sheetPath ? CHANGED_AFTER_PDF_DELETE() : CHANGED();
    throw error;
  }
  await audit(ctx, 'session_catalog_deleted', { user, context, doc: current });
  return reply(200, { ok: true });
}

// ── the profile sheet (#2451) ──────────────────────────────────────────────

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
