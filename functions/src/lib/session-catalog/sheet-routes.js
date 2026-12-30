/**
 * session-catalog/sheet-routes.js — the three routes of an entry's sheet PDF
 * (#2451): upload or replace, download, and remove. What a sheet may be and
 * where it is kept: ./sheet.js. They are wired up, behind the owner-only
 * role check, in ./handlers.js.
 */
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { toView, withChange } from './model.js';
import { emptyProfile } from './profile.js';
import {
  CHANGED,
  CHANGED_AFTER_PDF_DELETE,
  Refusal,
  audit,
  findEntry,
  ownSheetPath,
  readBody,
  readEntry,
  readEtag,
  readId,
  replaceUnderEtag,
  reply,
} from './route-kit.js';
import {
  MAX_SHEET_BYTES,
  MAX_SHEET_REQUEST_BYTES,
  SHEET_CONTAINER,
  SHEET_CONTENT_TYPE,
  buildSheetFile,
  contentDisposition,
  readSheetBytes,
  readSheetName,
  sheetBlobPath,
} from './sheet.js';

const SHEET_REFUSALS = Object.freeze({
  TOO_LARGE: () =>
    new Refusal(413, 'SHEET_TOO_LARGE', `A session sheet can be at most ${MAX_SHEET_BYTES / (1024 * 1024)} MB.`),
  EMPTY: () => new Refusal(400, 'EMPTY_FILE', 'The file is empty.'),
  NOT_A_PDF: () => new Refusal(415, 'NOT_A_PDF', 'The file is not a PDF, whatever its name says.'),
});

const NO_SHEET = () => new Refusal(404, 'SHEET_NOT_FOUND', 'This entry has no session sheet stored.');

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
 * Save the entry that names a new sheet, and decide what happens to the new
 * blob when the save fails. A refusal (412) means the entry was not written,
 * so the blob is removed. Any other failure may have come after the write
 * landed (the answer was lost on the way back), so the entry is read again:
 * when it names the blob, the save did land and is answered as one; when it
 * does not, the blob is removed; when it cannot be read, the blob is left,
 * because a file nothing names is better than an entry that names no file.
 */
async function saveNewSheet(ctx, next, blobPath) {
  const dropBlob = () => ctx.blobs.deleteBlob(SHEET_CONTAINER, blobPath).catch(() => {});
  try {
    return await replaceUnderEtag(ctx.store, next);
  } catch (error) {
    if (error instanceof Refusal) {
      await dropBlob();
      throw error;
    }
    let now;
    try {
      now = await findEntry(ctx.store, next.id);
    } catch {
      throw error;
    }
    if (ownSheetPath(now) === blobPath) return now;
    await dropBlob();
    throw error;
  }
}

/**
 * PUT cms/session-catalog/{id}/sheet — { name, contentBase64, etag }. The
 * etag is checked first, then the new blob is written, then the entry is
 * saved under that etag, then the old blob is removed. An entry save that did
 * not land removes the new blob again (saveNewSheet); a failed removal of the
 * old blob leaves it, and the audit row says so (oldSheetLeft).
 */
export async function uploadSheet(ctx, request, context, user) {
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
  const stored = await saveNewSheet(ctx, next, blobPath);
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
export async function downloadSheet(ctx, request, context, user) {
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
export async function removeSheet(ctx, request, context, user) {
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
  const stored = await replaceUnderEtag(ctx.store, next, path ? CHANGED_AFTER_PDF_DELETE : CHANGED);
  await audit(ctx, 'session_catalog_sheet_removed', {
    user,
    context,
    doc: next,
    fields: ['profile'],
    extra: { bytes: Number(current.profile.sheetFile.bytes) || 0 },
  });
  return reply(200, { ok: true, item: toView(stored ?? next) });
}
