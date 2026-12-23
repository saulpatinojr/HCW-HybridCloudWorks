/**
 * doc-vault/attachment-store.js — how the Doc Vault reads and removes the
 * items and blobs of a document's attachments. The routes are
 * ./attachments.js; removing every attachment of a document that is deleted
 * for good is called from eraseDocument (./vault-store.js).
 *
 * The item (in the `doc_vault` container) holds the file's name, kind, size
 * and where its bytes are; the bytes are a blob in private storage
 * (attachment-file.js says where and why). A blob is always removed before
 * its item, so a removal that is interrupted leaves an item with no bytes
 * (the download answers 404 and Remove finishes it), never bytes that no
 * item names.
 */
import { CONTAINER, DOC_TYPES } from './model.js';
import { ATTACHMENT_CONTAINER, isVaultBlobPath } from './attachment-file.js';
import { deleteQuietly } from './delete-quietly.js';

export const ATTACHMENTS_QUERY =
  'SELECT c.id, c.attachmentId, c.name, c.kind, c.contentType, c.bytes, c.blobPath, c.addedAt FROM c WHERE c.docType = @docType AND c.documentId = @id';

/** Files the library reads at once (files.js): far more than one person's shelf holds. */
export const MAX_LIBRARY_FILES = 2000;
export const ALL_ATTACHMENTS_QUERY = `SELECT TOP ${MAX_LIBRARY_FILES + 1} c.id, c.documentId, c.attachmentId, c.name, c.kind, c.contentType, c.bytes, c.sha256, c.blobPath, c.addedAt FROM c WHERE c.docType = @docType ORDER BY c.addedAt DESC`;

/** An item read from the query that can be shown or removed: it names an id and a blob of the vault's own. */
const isAttachmentRow = (row) =>
  typeof row?.id === 'string' &&
  typeof row.attachmentId === 'string' &&
  isVaultBlobPath(row.blobPath);

/** Oldest first; two files added in the same millisecond are put in id order, so every reader agrees. */
const byAge = (a, b) =>
  String(a.addedAt || '').localeCompare(String(b.addedAt || '')) ||
  String(a.attachmentId).localeCompare(String(b.attachmentId));

/** The attachments of a document, oldest first. */
export async function listAttachmentItems(deps, documentId) {
  const rows = await deps.store.queryDocs(CONTAINER, ATTACHMENTS_QUERY, [
    { name: '@docType', value: DOC_TYPES.attachment },
    { name: '@id', value: documentId },
  ]);
  return rows
    .filter(isAttachmentRow)
    .sort(byAge);
}

/** Every stored file, newest first, whichever document holds it, and whether some were left out. */
export async function listAllAttachmentItems(deps) {
  const rows = await deps.store.queryDocs(CONTAINER, ALL_ATTACHMENTS_QUERY, [
    { name: '@docType', value: DOC_TYPES.attachment },
  ]);
  return {
    items: rows.slice(0, MAX_LIBRARY_FILES).filter(isAttachmentRow),
    truncated: rows.length > MAX_LIBRARY_FILES,
  };
}

/**
 * Remove one attachment: its blob first (a blob already gone is not an
 * error: `deleteBlob` deletes if it exists), then its item.
 *
 * @param {object} deps
 * @param {{ id: string, blobPath: string }} item
 */
export async function removeAttachment(deps, item) {
  if (!isVaultBlobPath(item.blobPath)) throw new Error('not a Doc Vault attachment');
  await deps.blobs.deleteBlob(ATTACHMENT_CONTAINER, item.blobPath);
  await deleteQuietly(deps, item.id);
}

/** Remove every attachment of a document; a retry meets none, quietly. */
export async function removeAllAttachments(deps, documentId) {
  for (const item of await listAttachmentItems(deps, documentId)) {
    await removeAttachment(deps, item);
  }
}
