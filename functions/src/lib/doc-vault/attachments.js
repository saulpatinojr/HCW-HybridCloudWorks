/**
 * doc-vault/attachments.js — the files kept with a Doc Vault document (owner
 * decision 2026-12-05): uploaded files of the kinds in
 * file-kinds.js, beside the document's own text. A file sent on its own, as a
 * document of its own, is files.js. handlers.js registers these four beside the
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
import { createHash } from 'node:crypto';
import { recordMutationAudit } from '../audit.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { isTextKind } from './file-kinds.js';
import { auditCategory } from './folders.js';
import {
  ATTACHMENT_CONTAINER,
  ATTACHMENT_ID_PATTERN,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BASE64_CHARS,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_REQUEST_BYTES,
  attachmentDocId,
  attachmentSlot,
  buildAttachment,
  bytesAreKind,
  contentDisposition,
  isVaultBlobPath,
  readAttachmentName,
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
  NOT_PLAIN_TEXT,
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
export const auditFile = (deps, action, { user, context, doc, item }) =>
  recordMutationAudit(deps.store, {
    action,
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: {
      documentId: doc.id,
      version: doc.version ?? null,
      category: auditCategory(doc.category),
      attachmentId: item.attachmentId,
      kind: item.kind ?? null,
      bytes: item.bytes ?? null,
    },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

/** The attachment item `attachmentId` names on document `id`, or the 404. */
export async function readAttachment(deps, id, attachmentId) {
  const itemId = attachmentDocId(id, attachmentId);
  refuseIf(!itemId && ATTACHMENT_NOT_FOUND);
  const item = await readStored(deps, itemId, DOC_TYPES.attachment);
  // An item whose blob is not in the vault's own folder (only a hand edit
  // could make one) is not an attachment: nothing reads or deletes that blob.
  const ours =
    item &&
    item.documentId === id &&
    item.attachmentId === attachmentId &&
    isVaultBlobPath(item.blobPath);
  refuseIf(!ours && ATTACHMENT_NOT_FOUND);
  return item;
}

/** The uploaded file's bytes, checked: the size before decoding, then the kind from the bytes. */
function readFileBytes(body, kind) {
  const data = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
  refuseIf(data.length > MAX_ATTACHMENT_BASE64_CHARS && ATTACHMENT_TOO_LARGE);
  const bytes = Buffer.from(data, 'base64');
  refuseIf(bytes.length === 0 && EMPTY_FILE);
  refuseIf(bytes.length > MAX_ATTACHMENT_BYTES && ATTACHMENT_TOO_LARGE);
  const wrongKind = isTextKind(kind) ? NOT_PLAIN_TEXT : NOT_A_DOCUMENT_FILE;
  refuseIf(!bytesAreKind(bytes, kind) && wrongKind);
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

/** True when the item was written; false when its slot was taken first (by any server instance). */
async function createInSlot(deps, item) {
  try {
    await deps.store.createDoc(CONTAINER, item);
    return true;
  } catch (error) {
    if (isAlreadyExists(error)) return false;
    throw error;
  }
}

/** The first free slot's item, written create-only, or null when every slot is taken. */
async function claimSlot(deps, { taken, build }) {
  const free = [...Array(MAX_ATTACHMENTS).keys()].filter((slot) => !taken.has(slot));
  for (const item of free.map(build)) {
    if (await createInSlot(deps, item)) return item;
  }
  return null;
}

/**
 * The bytes stored once, then the item written into a free slot (see
 * attachment-file.js, "why a file has a slot"). When no slot is free, or the
 * write fails, the blob is removed again.
 */
async function storeAttachment(deps, { taken, build, bytes }) {
  const first = build(0);
  const dropBlob = () =>
    deps.blobs.deleteBlob(ATTACHMENT_CONTAINER, first.blobPath).catch(() => {});
  await deps.blobs.uploadBlob(ATTACHMENT_CONTAINER, first.blobPath, bytes, first.contentType, {
    overwrite: false,
  });
  const item = await claimSlot(deps, { taken, build }).catch(async (error) => {
    await dropBlob();
    throw error;
  });
  if (!item) await dropBlob();
  refuseIf(!item && TOO_MANY_ATTACHMENTS);
  return item;
}

/**
 * A document deleted for good (or moved to Trash) while the file was on its
 * way: take the file out again, so nothing is left that no document names.
 * A document's id comes from its category and title, so one deleted for good
 * and made again with the same title has the same id: it is told apart by
 * when it was created, and the file meant for the old one is not kept on the
 * new one. Answers the refusal. A read that fails is not taken for a document
 * that went: the error goes up and the request fails as 500, and the file
 * stays, named by its item (Remove takes it out once the store answers again).
 */
export async function refuseIfDocumentWent(deps, doc, item) {
  const now = await readStored(deps, doc.id, DOC_TYPES.document);
  const same = now && now.createdAt === doc.createdAt;
  if (same && !now.deletedAt) return;
  await removeAttachment(deps, item).catch(() => {});
  refuseIf(!same && NOT_FOUND);
  refuseIf(IN_TRASH);
}

/**
 * The file an upload request carries, checked: its name, its kind and its
 * bytes, with their fingerprint; `body` is the rest of what was sent.
 */
export async function readUploadedFile(request) {
  const read = await readJsonBodyWithin(request, MAX_ATTACHMENT_REQUEST_BYTES);
  refuseIf(read.tooLarge && ATTACHMENT_TOO_LARGE);
  const body = read.body && typeof read.body === 'object' ? read.body : {};
  const named = readAttachmentName(body.filename);
  refuseIf(named.error && { status: 400, code: 'BAD_FILENAME', error: named.error });
  const bytes = readFileBytes(body, named.kind);
  return { ...named, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), body };
}

/** Keep a checked file with `doc`, in the first slot not in `listed`. Answers its item. */
export function storeFile(deps, { doc, file, listed = [], user }) {
  const fileId = deps.uuid();
  const now = deps.now();
  const build = (slot) =>
    buildAttachment({
      documentId: doc.id,
      slot,
      fileId,
      name: file.name,
      kind: file.kind,
      bytes: file.bytes.length,
      sha256: file.sha256,
      adminId: adminIdOf(user),
      now,
    });
  const taken = new Set(listed.map((row) => attachmentSlot(row.attachmentId)));
  return storeAttachment(deps, { taken, build, bytes: file.bytes });
}

/**
 * POST cms/doc-vault/{id}/attachments — { filename, dataBase64 }. 201 with the
 * new attachment; 400 for a name or id that cannot be right; 404 no such
 * document; 409 the document is in Trash or already holds the most files;
 * 413 too large; 415 the contents are not the kind the name says.
 */
async function uploadAttachment(deps, { request, context, user }) {
  const { id } = readIds(request);
  const file = await readUploadedFile(request);
  const doc = await readDocument(deps, id);
  refuseIf(doc.deletedAt && IN_TRASH);
  const listed = await listAttachmentItems(deps, id);
  // Checked before the upload, so the usual refusal stores nothing; the slot
  // write in storeAttachment is what holds the limit when uploads race.
  refuseIf(listed.length >= MAX_ATTACHMENTS && TOO_MANY_ATTACHMENTS);
  const item = await storeFile(deps, { doc, file, listed, user });
  await refuseIfDocumentWent(deps, doc, item);
  await auditFile(deps, 'doc_vault_attachment_added', { user, context, doc, item });
  return json(201, { ok: true, attachment: toAttachmentView(item) });
}

/** GET cms/doc-vault/{id}/attachments/{attachmentId} — the file, as a download. */
async function downloadAttachment(deps, { request, context, user }) {
  const { id, attachmentId } = readIds(request);
  const doc = await readDocument(deps, id);
  const item = await readAttachment(deps, id, attachmentId);
  const blob = await deps.blobs.readBlobForDelivery(ATTACHMENT_CONTAINER, item.blobPath);
  refuseIf(!blob && ATTACHMENT_NOT_FOUND);
  // A read of a private file is recorded: who and when, never what.
  await auditFile(deps, 'doc_vault_read', { user, context, doc, item });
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
  await auditFile(deps, 'doc_vault_attachment_removed', {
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
