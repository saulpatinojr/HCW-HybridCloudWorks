/**
 * doc-vault/attachments.js — the files kept with a Doc Vault document (owner
 * decision 2026-12-05): uploaded Word (.docx) and PDF (.pdf) files, beside
 * the document's own text. handlers.js registers these four beside the
 * vault's other routes, behind the same publisher role:
 *
 *   GET    cms/doc-vault/{id}/attachments                  the list: name, kind, size, when
 *   POST   cms/doc-vault/{id}/attachments                  one file { filename, dataBase64 }
 *   GET    cms/doc-vault/{id}/attachments/{attachmentId}   the file, as a download
 *   DELETE cms/doc-vault/{id}/attachments/{attachmentId}   remove it
 *
 * What a file may be, its limits and where its bytes live: attachment-file.js.
 * Reading and removing the items and blobs: attachment-store.js.
 *
 * THE SAME RULES AS THE TEXT. A download writes a `doc_vault_read` audit row,
 * as opening a document does; an upload and a removal write one each. A row
 * holds the document id, the attachment id, the kind and the size, never the
 * file's name or its contents, and no log line names either. A document in
 * Trash keeps its files and can still be read, but takes no new file and
 * loses none until it is put back; deleting it for good removes its files
 * (vault-store.js eraseDocument).
 *
 * The attachments are separate items, not a field of the document, so adding
 * a file does not change the document's etag: a tab with the document open
 * can still save its text.
 */
import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import {
  ATTACHMENT_CONTAINER,
  ATTACHMENT_ID_PATTERN,
  ATTACHMENT_PREFIX,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BASE64_CHARS,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_REQUEST_BYTES,
  attachmentDocId,
  buildAttachment,
  contentDisposition,
  readAttachmentName,
  sniffAttachmentKind,
  toAttachmentView,
} from './attachment-file.js';
import { listAttachmentItems, removeAttachment } from './attachment-store.js';
import { CONTAINER, DOCUMENT_ID_PATTERN, DOC_TYPES, adminIdOf } from './model.js';
import {
  ATTACHMENT_NOT_FOUND,
  ATTACHMENT_TOO_LARGE,
  BAD_ATTACHMENT_ID,
  BAD_ID,
  EMPTY_FILE,
  IN_TRASH,
  NOT_A_DOCUMENT_FILE,
  NOT_FOUND,
  TOO_MANY_ATTACHMENTS,
  json,
  refuseIf,
} from './refusals.js';
import { readDocument, readStored } from './vault-store.js';

const readIds = (request) => {
  const id = String(request.params?.id || '');
  refuseIf(!DOCUMENT_ID_PATTERN.test(id) && BAD_ID);
  const attachmentId = request.params?.attachmentId;
  if (attachmentId === undefined) return { id, attachmentId: null };
  const clean = String(attachmentId);
  refuseIf(!ATTACHMENT_ID_PATTERN.test(clean) && BAD_ATTACHMENT_ID);
  return { id, attachmentId: clean };
};

/** One audit row from ids, the kind and the size: never the file's name. */
const audit = (deps, action, { user, context, doc, item }) =>
  recordMutationAudit(deps.store, {
    action,
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: {
      documentId: doc.id,
      version: doc.version ?? null,
      category: doc.category ?? null,
      attachmentId: item.attachmentId,
      kind: item.kind ?? null,
      bytes: item.bytes ?? null,
    },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

/** The attachment item `attachmentId` names on document `id`, or the 404. */
async function readAttachment(deps, id, attachmentId) {
  const item = await readStored(deps, attachmentDocId(id, attachmentId), DOC_TYPES.attachment);
  refuseIf(
    !(item && item.documentId === id && item.attachmentId === attachmentId) && ATTACHMENT_NOT_FOUND
  );
  return item;
}

/** The uploaded file's bytes, checked: the size before decoding, then the kind from the bytes. */
function readFileBytes(body, kind) {
  const data = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
  refuseIf(data.length > MAX_ATTACHMENT_BASE64_CHARS && ATTACHMENT_TOO_LARGE);
  const bytes = Buffer.from(data, 'base64');
  refuseIf(bytes.length === 0 && EMPTY_FILE);
  refuseIf(bytes.length > MAX_ATTACHMENT_BYTES && ATTACHMENT_TOO_LARGE);
  refuseIf(sniffAttachmentKind(bytes) !== kind && NOT_A_DOCUMENT_FILE);
  return bytes;
}

/** GET cms/doc-vault/{id}/attachments */
async function listAttachments(deps, { request }) {
  const { id } = readIds(request);
  await readDocument(deps, id);
  const items = await listAttachmentItems(deps, id);
  return json(200, {
    ok: true,
    attachments: items.map(toAttachmentView),
    limit: MAX_ATTACHMENTS,
    maxBytes: MAX_ATTACHMENT_BYTES,
  });
}

/** The work after the bytes are stored: the item, written create-only; the blob removed again if that fails. */
async function storeAttachment(deps, { item, bytes }) {
  await deps.blobs.uploadBlob(ATTACHMENT_CONTAINER, item.blobPath, bytes, item.contentType, {
    overwrite: false,
  });
  try {
    await deps.store.createDoc(CONTAINER, item);
  } catch (error) {
    await deps.blobs.deleteBlob(ATTACHMENT_CONTAINER, item.blobPath).catch(() => {});
    throw error;
  }
}

/**
 * A document deleted for good (or moved to Trash) while the file was on its
 * way: take the file out again, so nothing is left that no document names.
 * Answers the refusal. A read that fails is not taken for a document that
 * went: the error goes up and the request fails as 500, and the file stays,
 * named by its item (Remove takes it out once the store answers again).
 */
async function refuseIfDocumentWent(deps, id, item) {
  const now = await readStored(deps, id, DOC_TYPES.document);
  if (now && !now.deletedAt) return;
  await removeAttachment(deps, item).catch(() => {});
  refuseIf(!now && NOT_FOUND);
  refuseIf(IN_TRASH);
}

/**
 * Two uploads at the same moment can both pass the count before either is
 * written. So once the file is stored the list is read again, and a file that
 * stands past the limit in the list's fixed order (oldest first, then by id)
 * takes itself out and is refused. Every racing upload reads the same order,
 * so the files kept are the first ones in it, and the document never stays
 * above the limit.
 */
async function refuseIfPastLimit(deps, id, item) {
  const items = await listAttachmentItems(deps, id);
  const place = items.findIndex((row) => row.id === item.id);
  if (place < MAX_ATTACHMENTS) return;
  await removeAttachment(deps, item).catch(() => {});
  refuseIf(TOO_MANY_ATTACHMENTS);
}

/**
 * POST cms/doc-vault/{id}/attachments — { filename, dataBase64 }. 201 with the
 * new attachment; 400 for a name or id that cannot be right; 404 no such
 * document; 409 the document is in Trash or already holds the most files;
 * 413 too large; 415 not a real .docx or .pdf.
 */
async function uploadAttachment(deps, { request, context, user }) {
  const { id } = readIds(request);
  const read = await readJsonBodyWithin(request, MAX_ATTACHMENT_REQUEST_BYTES);
  refuseIf(read.tooLarge && ATTACHMENT_TOO_LARGE);
  const body = read.body && typeof read.body === 'object' ? read.body : {};
  const named = readAttachmentName(body.filename);
  refuseIf(named.error && { status: 400, code: 'BAD_FILENAME', error: named.error });
  const bytes = readFileBytes(body, named.kind);
  const doc = await readDocument(deps, id);
  refuseIf(doc.deletedAt && IN_TRASH);
  // Checked before the write, so the usual refusal costs no upload;
  // refuseIfPastLimit settles two uploads at the very same moment.
  refuseIf((await listAttachmentItems(deps, id)).length >= MAX_ATTACHMENTS && TOO_MANY_ATTACHMENTS);
  const item = buildAttachment({
    documentId: id,
    attachmentId: deps.uuid(),
    name: named.name,
    kind: named.kind,
    bytes: bytes.length,
    adminId: adminIdOf(user),
    now: deps.now(),
  });
  await storeAttachment(deps, { item, bytes });
  await refuseIfDocumentWent(deps, id, item);
  await refuseIfPastLimit(deps, id, item);
  await audit(deps, 'doc_vault_attachment_added', { user, context, doc, item });
  return json(201, { ok: true, attachment: toAttachmentView(item) });
}

/** GET cms/doc-vault/{id}/attachments/{attachmentId} — the file, as a download. */
async function downloadAttachment(deps, { request, context, user }) {
  const { id, attachmentId } = readIds(request);
  const doc = await readDocument(deps, id);
  const item = await readAttachment(deps, id, attachmentId);
  // Only a blob in the vault's own folder is ever read, as listing and removing require.
  refuseIf(!String(item.blobPath ?? '').startsWith(ATTACHMENT_PREFIX) && ATTACHMENT_NOT_FOUND);
  const blob = await deps.blobs.readBlobForDelivery(ATTACHMENT_CONTAINER, item.blobPath);
  refuseIf(!blob && ATTACHMENT_NOT_FOUND);
  // A read of a private file is recorded: who and when, never what.
  await audit(deps, 'doc_vault_read', { user, context, doc, item });
  return {
    status: 200,
    headers: {
      'Content-Type': item.contentType,
      'Content-Disposition': contentDisposition(item.name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
    body: blob.body,
  };
}

/** DELETE cms/doc-vault/{id}/attachments/{attachmentId} */
async function deleteAttachment(deps, { request, context, user }) {
  const { id, attachmentId } = readIds(request);
  const doc = await readDocument(deps, id);
  refuseIf(doc.deletedAt && IN_TRASH);
  const item = await readAttachment(deps, id, attachmentId);
  await removeAttachment(deps, item);
  await audit(deps, 'doc_vault_attachment_removed', {
    user,
    context,
    doc,
    item,
  });
  return json(200, { ok: true, removed: attachmentId });
}

/** Handler name → what a failure says it was doing, the work (handlers.js registers them). */
export const ATTACHMENT_ROUTES = Object.freeze({
  listAttachments: ['list the attached files', listAttachments],
  uploadAttachment: ['attach the file', uploadAttachment],
  downloadAttachment: ['read the attached file', downloadAttachment],
  deleteAttachment: ['remove the attached file', deleteAttachment],
});
