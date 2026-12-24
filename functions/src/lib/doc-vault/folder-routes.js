/**
 * doc-vault/folder-routes.js — the routes that change the owner's folder
 * list (folders.js says what a folder is, folder-store.js where it is kept).
 *
 *   POST cms/doc-vault/folders          { name }            add a folder
 *   POST cms/doc-vault/folders/remove   { name }            remove a folder that holds nothing
 *   POST cms/doc-vault/folders/rename   { name, newName }   rename a folder (the work is in folder-rename.js)
 *
 * All need the publisher role, like every vault route, and no agent key may
 * call them (agent-content/admin-access.js lists none of them). The name travels
 * in the body, never in the address, because addresses are recorded by
 * request telemetry and a folder name is the owner's private data. For the
 * same reason the audit row holds how many folders there are, never a name.
 *
 * REMOVING IS ONLY FOR AN EMPTY FOLDER. A folder that still holds a document,
 * one in Trash included, is refused (FOLDER_NOT_EMPTY): move or delete the
 * documents first. A built-in folder is never removed (FOLDER_BUILT_IN).
 */
import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { CONTAINER, adminIdOf } from './model.js';
import {
  MAX_OWN_FOLDERS,
  cleanFolderName,
  findFolder,
  folderList,
  isBuiltInFolder,
  sameFolderName,
} from './folders.js';
import { FOLDERS_DOCUMENT_ID, changeFolders, folderHoldsDocuments } from './folder-store.js';
import { earlierSpellings, forgetInNotes } from './folder-notes.js';
import { Refusal, json, refuseIf } from './refusals.js';

/** A folder request is one short name. */
export const MAX_FOLDER_REQUEST_BYTES = 2 * 1024;

const TOO_LARGE = {
  status: 413,
  code: 'TOO_LARGE',
  error: 'The request is too large. Nothing was changed.',
};
export const FOLDER_EXISTS = {
  status: 409,
  code: 'FOLDER_EXISTS',
  error: 'The vault already has a folder with that name. Capitals do not make a name different.',
};
export const FOLDER_LIMIT = {
  status: 409,
  code: 'FOLDER_LIMIT',
  error: `The vault can hold ${MAX_OWN_FOLDERS} folders of your own. Remove an empty one first.`,
};
export const FOLDER_BUILT_IN = {
  status: 409,
  code: 'FOLDER_BUILT_IN',
  error: 'That folder comes with the vault and cannot be removed.',
};
export const FOLDER_NOT_FOUND = { status: 404, code: 'FOLDER_NOT_FOUND', error: 'No such folder.' };
export const FOLDER_NOT_EMPTY = {
  status: 409,
  code: 'FOLDER_NOT_EMPTY',
  error:
    'That folder still holds documents, in the vault or in Trash. Move them to another folder or delete them for good, then remove it.',
};

/** The body of a folder request, within its size cap; the 413 when it is larger. */
export async function readFolderRequest(request) {
  const read = await readJsonBodyWithin(request, MAX_FOLDER_REQUEST_BYTES);
  refuseIf(read.tooLarge && TOO_LARGE);
  return read.body;
}

const readName = async (request) => (await readFolderRequest(request))?.name;

/**
 * One row per change, from counts only: a folder name is never written.
 * `extra` is more counts (how many documents a rename moved), never text.
 */
export const auditFolders = (deps, action, { user, context, count, extra = {} }) =>
  recordMutationAudit(deps.store, {
    action,
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${FOLDERS_DOCUMENT_ID}`,
    details: { ownFolders: count, ...extra },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

/** The folder list an answer carries after a change, each unfinished rename marked. */
export const foldersAnswer = ({ own, notes }) => folderList(own, undefined, notes);

/** POST cms/doc-vault/folders — { name } */
async function addFolder(deps, { request, context, user }) {
  const name = cleanFolderName(await readName(request));
  const after = await changeFolders(deps, (names, rows) => {
    refuseIf(findFolder(name, names) && FOLDER_EXISTS);
    refuseIf(names.length >= MAX_OWN_FOLDERS && FOLDER_LIMIT);
    // A folder added afresh is never the source of an old rename: its name comes off every note.
    const cleared = forgetInNotes(rows, (from) => sameFolderName(from, name));
    return [...cleared, { name, addedAt: deps.now().toISOString(), addedBy: adminIdOf(user) }];
  });
  await auditFolders(deps, 'doc_vault_folder_added', { user, context, count: after.own.length });
  return json(201, {
    ok: true,
    folder: { name, builtIn: false, count: 0 },
    folders: foldersAnswer(after),
  });
}

/** The stored spelling of the folder to remove, or the refusal that says why it cannot be. */
function removable(wanted, names) {
  const name = findFolder(wanted, names);
  if (!name) throw new Refusal(FOLDER_NOT_FOUND);
  if (isBuiltInFolder(name)) throw new Refusal(FOLDER_BUILT_IN);
  return name;
}

/**
 * Does the folder hold a document, in the vault or in Trash? A rename that
 * only changed the folder's capitals and stopped part-way leaves documents
 * under the earlier spelling (folder-notes.js); they are this folder's too,
 * so each noted spelling is looked under as well.
 */
async function holdsDocuments(deps, rows, name) {
  const row = rows.find((each) => each?.name === name);
  for (const spelling of [name, ...earlierSpellings(row)]) {
    if (await folderHoldsDocuments(deps, spelling)) return true;
  }
  return false;
}

/**
 * The rows without one folder. A rename that was never finished leaves a
 * note on its new folder of the names it was moving documents out of
 * (folder-notes.js); the removed name is taken off every note too, so a
 * folder added later under the same name is never mistaken for it.
 */
const withoutFolder = (rows, name) =>
  forgetInNotes(
    rows.filter((row) => row?.name !== name),
    (from) => sameFolderName(from, name)
  );

/** POST cms/doc-vault/folders/remove — { name } */
async function removeFolder(deps, { request, context, user }) {
  const wanted = await readName(request);
  refuseIf(typeof wanted !== 'string' && FOLDER_NOT_FOUND);
  const after = await changeFolders(deps, async (names, rows) => {
    const name = removable(wanted, names);
    refuseIf((await holdsDocuments(deps, rows, name)) && FOLDER_NOT_EMPTY);
    return withoutFolder(rows, name);
  });
  await auditFolders(deps, 'doc_vault_folder_removed', { user, context, count: after.own.length });
  return json(200, { ok: true, removed: true, folders: foldersAnswer(after) });
}

/** Handler name → what a failure says it was doing, the work (handlers.js ROUTES). */
export const FOLDER_ROUTES = Object.freeze({
  addFolder: ['add the folder', addFolder],
  removeFolder: ['remove the folder', removeFolder],
});
