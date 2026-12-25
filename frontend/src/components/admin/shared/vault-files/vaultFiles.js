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
 * A TEXT DOCUMENT CAN BE PICKED TOO (2026-12-24). A document written in the
 * vault as text has no file, so its reference is its document id alone,
 * `{ documentId }`. The list route names the text documents in `documents`;
 * a server from before that answers no such list, `documents` is then null
 * here, and none is offered, because that server would not keep the
 * reference. In every list on the page a text document is a row shaped like
 * a stored file (`documentRow`), so one list, one filter and one preview
 * serve both.
 *
 *   GET  cms/doc-vault/{documentId}        a text document, with its text
 *   POST cms/doc-vault/{documentId}/scan   read one for a form (documentScan.js)
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before these routes reads `files` as a
 * document's id and answers 404 (405 to the POST); `filesRouteMissing` is that.
 */
import { authedFetch, getJSON, postJSON } from '@/lib/api';
import { LINK_PARAMS } from '@/lib/itemLinks';
import {
  FILE_KINDS,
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

/** The kind a text document is drawn and downloaded as: its text is Markdown. */
export const TEXT_DOCUMENT_KIND = 'md';

/** A text document as a row of the file list: no file id, and its title as its name. */
export const documentRow = (doc) => ({
  id: null,
  documentId: doc.id,
  name: doc.title,
  title: doc.title,
  category: doc.category,
  tags: doc.tags ?? [],
  kind: TEXT_DOCUMENT_KIND,
  bytes: doc.bodyBytes ?? null,
  addedAt: doc.updatedAt ?? doc.createdAt ?? null,
  textDocument: true,
});

/**
 * Every stored file, as `{ files, documents, truncated, maxBytes }`.
 * `documents` is the text documents as rows, or null from a server that does
 * not list them.
 */
export async function loadVaultFiles() {
  const answer = await getJSON(VAULT_FILES_ROUTE);
  return {
    files: Array.isArray(answer?.files) ? answer.files : [],
    documents: Array.isArray(answer?.documents) ? answer.documents.map(documentRow) : null,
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

/** Does this reference name a text document (no file of its own)? */
export const isTextRef = (ref) => Boolean(ref?.documentId) && !ref.attachmentId;

const documentRoute = (documentId) => `cms/doc-vault/${encodeURIComponent(documentId)}`;

/** A stored file's bytes, or a text document's text as bytes. */
export async function readVaultFile(ref) {
  if (isTextRef(ref)) {
    const answer = await getJSON(documentRoute(ref.documentId));
    return new Blob([answer?.document?.body ?? ''], { type: 'text/markdown' });
  }
  const response = await authedFetch(attachmentRoute(ref.documentId, ref.attachmentId), {
    method: 'GET',
  });
  return response.blob();
}

/** The ids a listed row is read by: a file's two, or a text document's one. */
export const refOf = (file) =>
  file.textDocument
    ? { documentId: file.documentId }
    : { documentId: file.documentId, attachmentId: file.id };
/** One string for a reference, to compare and to key by. */
export function refKey(ref) {
  if (!ref) return '';
  return isTextRef(ref) ? String(ref.documentId) : `${ref.documentId}/${ref.attachmentId}`;
}

/**
 * The vault's own row for a reference, or null. Null also means "cannot
 * say": the list has not landed, could not be read, was cut short before
 * this row, or comes from a server that does not list text documents.
 * @param {{ documentId: string, attachmentId?: string }} ref
 * @param {{ status?: string, rows?: object[] }} library what useVaultFiles answers
 */
export function listedRow(ref, library) {
  if (!ref?.documentId || library?.status !== 'ready') return null;
  const key = refKey(ref);
  return (library.rows ?? []).find((file) => refKey(refOf(file)) === key) ?? null;
}

/**
 * The name to show for an entry a record keeps. The vault owns the name, so
 * it is read from the vault's list, which a screen reads each time it is
 * opened: a text document's name is its
 * title, which can be edited there. The name kept on the record is what the
 * file was called when it was chosen; it is shown only when the list cannot
 * say (see listedRow), and it is never rewritten from here.
 */
export function liveName(entry, library) {
  const name = listedRow(entry?.vault, library)?.name;
  return typeof name === 'string' && name.trim() ? name : entry?.name;
}

/** Stored files and text documents as one list, newest first. */
export function libraryRows({ files = [], documents = null } = {}) {
  if (!documents?.length) return files;
  return [...files, ...documents].sort((a, b) =>
    String(b.addedAt ?? '').localeCompare(String(a.addedAt ?? ''))
  );
}

/** The kind an entry kept on a record is shown and downloaded as. */
export const entryKind = (entry) =>
  isTextRef(entry?.vault) ? TEXT_DOCUMENT_KIND : kindFromName(entry?.name);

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

/**
 * A listed row's kind, or the kind of an entry kept on a record. A kind that
 * is given is taken as it is, even when it is empty, so a shown entry
 * (shownEntry) is never given a kind from its new name.
 */
export const kindOf = (file) => (file && 'kind' in file ? file.kind : entryKind(file));

/**
 * An entry as a screen draws it: the name read live (liveName), and the kind
 * fixed from the entry as it is kept, so a new name never changes how the
 * file is previewed or what extension its download gets. For the screen
 * only; a save sends the entry as the record keeps it. An entry that is not
 * a vault reference is answered as it is.
 */
export function shownEntry(entry, library) {
  if (!entry?.vault) return entry;
  return { ...entry, name: liveName(entry, library), kind: entryKind(entry) };
}

const TYPE_OF_KIND = Object.freeze({ pdf: 'pdf', docx: 'office', xlsx: 'office', pptx: 'office' });

/** Which of the vault's type groups (docVaultModel.js TYPE_GROUPS) a row is in. */
export function typeOfRow(file) {
  if (file.textDocument) return 'text';
  const kind = kindOf(file);
  if (FILE_KINDS[kind]?.show === 'image') return 'image';
  return TYPE_OF_KIND[kind] ?? 'other';
}

/** The rows that match the words (name, title, category, tags), the category and the type. */
export function filterVaultFiles(files, { q = '', category = '', type = '' } = {}) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return files.filter((file) => {
    if (category && file.category !== category) return false;
    if (type && typeOfRow(file) !== type) return false;
    const text = [file.name, file.title, file.category, ...(file.tags ?? [])]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * The address that opens one document in the Doc Vault (`?document=`, read
 * by the page's useLinkedDocument.js). The vault needs the publisher role, so
 * a Page open to editors draws this link only for a role that can follow it.
 * It is made here, not in lib/itemLinks.js, because only the vault's own
 * files may name its address (functions/src/lib/doc-vault/no-leak.test.js).
 */
export const vaultDocumentHref = (documentId) =>
  `/admin/doc-vault?${LINK_PARAMS.document}=${encodeURIComponent(String(documentId))}`;
