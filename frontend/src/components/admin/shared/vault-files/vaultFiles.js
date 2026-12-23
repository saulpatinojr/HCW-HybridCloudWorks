/**
 * The Doc Vault's stored files, for any Page that lets the owner pick one
 * (the Ambassador application window is the first). The vault owns the files;
 * a Page keeps a REFERENCE, the two ids below, never a copy of the bytes, so
 * there is one file however many records point at it.
 *
 *   GET  cms/doc-vault/files   every stored file outside Trash
 *   POST cms/doc-vault/files   store one (the same file twice answers the first)
 *   GET  cms/doc-vault/{documentId}/attachments/{attachmentId}   its bytes
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before these routes reads `files` as a
 * document's id and answers 404 (405 to the POST); `filesRouteMissing` is that.
 */
import { authedFetch, getJSON, postJSON } from '@/lib/api';
import {
  MAX_ATTACHMENT_BYTES,
  VAULT_FILES_ROUTE,
  attachmentProblem,
  attachmentRoute,
  fileToBase64,
  kindFromName,
} from '@/pages/admin/docVault/attachmentsModel';

export const FILES_NOT_AVAILABLE_YET =
  'The server has not been updated to keep files like this in the Doc Vault yet.';
export const UNREADABLE = 'This file could not be read.';

/** The longest a tag may be, and how many a stored file is given here. */
const MAX_TAG_CHARS = 40;

/** Did a server that has no files route answer? */
export const filesRouteMissing = (error) => error?.status === 404 || error?.status === 405;

/** Every stored file, as `{ files, truncated, maxBytes }`. */
export async function loadVaultFiles() {
  const answer = await getJSON(VAULT_FILES_ROUTE);
  return {
    files: Array.isArray(answer?.files) ? answer.files : [],
    truncated: Boolean(answer?.truncated),
    maxBytes: Number.isFinite(answer?.maxBytes) ? answer.maxBytes : MAX_ATTACHMENT_BYTES,
  };
}

/** A name as a tag the vault accepts: no comma, no leading #, at most 40 characters. */
export const tagFrom = (text) =>
  String(text ?? '')
    .replace(/[,\s]+/g, ' ')
    .replace(/^[#\s]+/, '')
    .slice(0, MAX_TAG_CHARS)
    .trim();

/**
 * Check one chosen file and store it in the vault. Resolves to the API's
 * answer, `{ outcome: 'created'|'already_stored', file }`; throws an error
 * whose message is a sentence to show.
 * @param {File} file
 * @param {{ category?: string, tags?: string[], maxBytes?: number }} [options]
 */
export async function storeVaultFile(file, { category, tags = [], maxBytes } = {}) {
  const why = await attachmentProblem(file, { maxBytes }).catch(() => UNREADABLE);
  if (why) throw new Error(why);
  const dataBase64 = await fileToBase64(file).catch(() => {
    throw new Error(UNREADABLE);
  });
  try {
    return await postJSON(VAULT_FILES_ROUTE, {
      filename: file.name,
      dataBase64,
      ...(category ? { category } : {}),
      tags: tags.map(tagFrom).filter(Boolean),
    });
  } catch (error) {
    if (filesRouteMissing(error)) {
      throw Object.assign(new Error(FILES_NOT_AVAILABLE_YET), { status: error.status });
    }
    throw error;
  }
}

/** A stored file's bytes. */
export async function readVaultFile({ documentId, attachmentId }) {
  const response = await authedFetch(attachmentRoute(documentId, attachmentId), { method: 'GET' });
  return response.blob();
}

/** The ids a listed file is read by. */
export const refOf = (file) => ({ documentId: file.documentId, attachmentId: file.id });
/** One string for a reference, to compare and to key by. */
export const refKey = (ref) => (ref ? `${ref.documentId}/${ref.attachmentId}` : '');

/**
 * What a record keeps for a listed file: its name and size as they were, and
 * the reference. The shape the server's cleanFiles keeps
 * (functions/src/lib/ambassador/fields.js).
 */
export const entryFor = (file, extra = {}) => ({
  name: file.name,
  bytes: file.bytes ?? null,
  uploadedAt: file.addedAt ?? null,
  vault: refOf(file),
  ...extra,
});

export const kindOf = (file) => file?.kind || kindFromName(file?.name);

/** The files that match the words (name, title, category, tags) and the category. */
export function filterVaultFiles(files, { q = '', category = '' } = {}) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return files.filter((file) => {
    if (category && file.category !== category) return false;
    const text = [file.name, file.title, file.category, ...(file.tags ?? [])]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
