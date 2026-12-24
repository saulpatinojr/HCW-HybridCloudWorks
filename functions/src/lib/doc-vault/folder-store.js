/**
 * doc-vault/folder-store.js — where the owner's folder names are kept
 * (folders.js says what a folder is): ONE record in the vault's own
 * container, beside the documents.
 *
 * WHY IT CAN NEVER BE TAKEN FOR A DOCUMENT. Its id is fixed
 * (`vault-folders`) and its kind is `docType: 'folders'`. Every list, search,
 * count, Trash and file query in the vault asks for one named kind
 * (`c.docType = @docType`), and opening a document by id refuses any item of
 * another kind (vault-store.js readStored), so this record is never listed,
 * counted, searched, opened, trashed or offered by a picker. It is handled
 * exactly as the id salt item already is. A new document's id is 32 hex
 * characters or a UUID (model.js), so no document can be given this id.
 *
 * WRITES. The record is read, changed and written back under its etag (the
 * stamp of the version that was read), so two tabs adding a folder at once
 * cannot lose one: the second write is refused, read again and tried once
 * more, and after that the owner is told to try again.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { CONTAINER, DOC_TYPES } from './model.js';
import { findFolder, ownFolderNames } from './folders.js';
import { folderNotes } from './folder-notes.js';
import { Refusal } from './refusals.js';

export const FOLDERS_DOCUMENT_ID = 'vault-folders';

/** Does any document, Trash included, carry this category? One row is enough to know. */
export const DOCUMENTS_IN_FOLDER_QUERY =
  'SELECT TOP 1 c.id FROM c WHERE c.docType = @docType AND c.category = @category';

export const FOLDERS_CHANGED = {
  status: 412,
  code: 'CONFLICT',
  error: 'The folder list was changed somewhere else at the same moment. Nothing was changed here; try again.',
};

/** The stored record, or null when no folder was ever added (or the item is not the folder record). */
async function readRecord(deps) {
  const stored = await deps.store.readDoc(CONTAINER, FOLDERS_DOCUMENT_ID, FOLDERS_DOCUMENT_ID);
  return stored && stored.docType === DOC_TYPES.folders ? stored : null;
}

/** The owner's folder names, in the order added. */
export const readOwnFolders = async (deps) => ownFolderNames(await readRecord(deps));

/** What a stored record says: the names in the order added, and each folder's unfinished-rename note. */
const foldersOf = (record) => ({ own: ownFolderNames(record), notes: folderNotes(record?.folders) });

/**
 * The owner's folders with their notes, for an answer's folder list
 * (folders.js folderList): `{ own, notes }`.
 */
export const readFolders = async (deps) => foldersOf(await readRecord(deps));

/**
 * The folders one stored document may be saved in: the owner's own, and the
 * category the document already carries even when that is no longer a
 * folder. A folder can be removed in the instant a document is being filed
 * in it; the document left behind must still open, save and be filed
 * somewhere else, so its own category is never a reason to refuse its save.
 * @param {string[]} own The owner's folder names (readOwnFolders).
 * @param {{ category?: unknown }} current The document as stored.
 */
export function foldersForDocument(own, current) {
  const held = current?.category;
  if (typeof held !== 'string' || !held || findFolder(held, own)) return own;
  return [...own, held];
}

/** Is a document filed in this folder, in the vault or in its Trash? */
export async function folderHoldsDocuments(deps, name) {
  const rows = await deps.store.queryDocs(CONTAINER, DOCUMENTS_IN_FOLDER_QUERY, [
    { name: '@docType', value: DOC_TYPES.document },
    { name: '@category', value: name },
  ]);
  return rows.length > 0;
}

/** Write the changed list: create the record the first time, else replace it under its etag. */
async function writeRecord(deps, record, folders) {
  const updatedAt = deps.now().toISOString();
  if (!record) {
    return deps.store.createDoc(CONTAINER, {
      id: FOLDERS_DOCUMENT_ID,
      docType: DOC_TYPES.folders,
      folders,
      createdAt: updatedAt,
      updatedAt,
    });
  }
  return deps.store.replaceDocIfMatch(CONTAINER, { ...record, folders, updatedAt });
}

/**
 * Change the folder list. `change(names, rows)` is given what is stored now
 * and answers the new rows, or throws a refusal; it runs again on what is
 * stored then if another write got in first, once. A `change` that hands
 * back the very `rows` it was given changes nothing, and nothing is written.
 *
 * @param {object} deps
 * @param {(names: string[], rows: object[]) => Promise<object[]>|object[]} change
 * @returns {Promise<{ own: string[], notes: Map<string, string[]> }>} the
 *   owner's folders after the write, as readFolders gives them
 */
export async function changeFolders(deps, change) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const record = await readRecord(deps);
    const rows = Array.isArray(record?.folders) ? record.folders : [];
    const next = await change(ownFolderNames(record), rows);
    // The same rows handed back: nothing to change, so nothing is written.
    if (next === rows) return foldersOf(record);
    try {
      await writeRecord(deps, record, next);
      return foldersOf({ folders: next });
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new Refusal(FOLDERS_CHANGED);
}
