/**
 * A reference to something kept in the Doc Vault, as another Page's record
 * stores it. This file imports nothing, so any validator may use it.
 */
const VAULT_ID = /^[A-Za-z0-9_-]{1,128}$/;

const idText = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : '');

/**
 * A reference to something kept in the Doc Vault, or null. Two shapes:
 * `{ documentId, attachmentId }` names a stored file, and `{ documentId }`
 * alone names a text document (a pasted or uploaded letter, which has no
 * file). Only a missing `attachmentId` (the key absent, or null) means a text
 * document. One that is sent but is not a valid id, an empty string included,
 * makes the whole reference invalid; it is never quietly turned into a
 * document reference, so a browser that lost a file's id cannot store a
 * pointer to the wrong thing.
 * Only the shape is checked: the vault's own routes decide who may read the
 * file or the document, and answer 404 for one that is gone.
 */
export function cleanVaultRef(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const documentId = idText(value.documentId);
  if (!VAULT_ID.test(documentId)) return null;
  if (value.attachmentId === undefined || value.attachmentId === null) return { documentId };
  const attachmentId = idText(value.attachmentId);
  return VAULT_ID.test(attachmentId) ? { documentId, attachmentId } : null;
}

/** One string for a reference, to compare two by. */
export const vaultRefKey = (ref) =>
  ref.attachmentId ? `${ref.documentId}/${ref.attachmentId}` : ref.documentId;
