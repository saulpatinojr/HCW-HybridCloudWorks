/**
 * Renaming a folder of the owner's own, the page's pure half: what the name
 * box says before anything is sent, the words for each way the server
 * refuses, and the loop that asks again while documents are still moving.
 * No React. The server's half is functions/src/lib/doc-vault/folder-rename.js.
 *
 *   POST cms/doc-vault/folders/rename  { name, newName }
 *
 * Both names travel in the body, never in the address: a folder name is the
 * owner's private text, and an address is what request logs keep.
 *
 * ONE REQUEST MOVES A BOUNDED NUMBER OF DOCUMENTS. The server answers
 * `done: false` with how many are left when a folder holds more than it
 * moves at once, and the same request sent again carries on. So the page
 * asks until `done` is true. Asking again is always safe: the server moves
 * what is left and never moves a document twice.
 */
import { FOLDER_RENAME_ROUTE } from './docVaultModel';
import { FOLDER_NAME_TAKEN, folderNameRuleProblem, tidyFolderName } from './foldersModel';

/** The most requests one rename makes. At 100 documents a request this is far more than any vault needs. */
export const MAX_RENAME_REQUESTS = 60;
/** Requests in a row that move nothing before the page stops asking. */
const MAX_IDLE_REQUESTS = 3;

/** Did a server with no rename route answer? Its 404 or 405 carries no code; the route's own always do. */
const renameRouteMissing = (error) =>
  (error?.status === 404 || error?.status === 405) && !error?.code;

export const RENAME_NOT_AVAILABLE_YET =
  'Renaming a folder arrives with the next server deploy. Nothing was changed.';
export const STILL_RENAMING = 'A folder is still being renamed. Wait for it to finish.';
/** Added to a failure that came after some documents had already moved. */
export const PART_WAY =
  'Some documents already carry the new name and the rest still carry the old one. Rename the folder to the same name again to move the rest.';

const REFUSALS = {
  FOLDER_EXISTS: FOLDER_NAME_TAKEN,
  FOLDER_BUILT_IN: 'A built-in folder cannot be renamed.',
  FOLDER_NOT_FOUND:
    'That folder is no longer there. Press Refresh to see the folders as they are now.',
  CONFLICT:
    'The folders were changed somewhere else at the same moment. Nothing was changed; try again.',
  RENAME_STALLED: 'The documents could not all be moved this time.',
};
const FAILED = 'The folder could not be renamed this time. Try again.';

/** One plain sentence for a failed rename. */
export function renameFailure(error) {
  if (renameRouteMissing(error)) return RENAME_NOT_AVAILABLE_YET;
  if (error?.status === 403) return 'Renaming a folder needs the publisher role.';
  // INVALID is the server's check of the name: its sentence says which rule, and never repeats the name.
  if (error?.code === 'INVALID' && error?.message) return error.message;
  return REFUSALS[error?.code] || FAILED;
}

/**
 * The plain-words reason a folder cannot be given this name, or null.
 *
 * A built-in folder's name is refused here. Another folder of the owner's
 * own is left to the server, on purpose: a rename that stopped part-way
 * leaves both names on the rail, and typing the new name again is how it is
 * finished, which the server can tell from a name that is simply taken.
 *
 * @param {string} value What is typed.
 * @param {{ name: string, builtIn: boolean }[]} folders The folders there are now.
 */
export function renameProblem(value, folders = []) {
  const broken = folderNameRuleProblem(value);
  if (broken) return broken;
  const name = tidyFolderName(value).toLowerCase();
  const builtIn = folders.some(
    (folder) => folder.builtIn && tidyFolderName(folder.name).toLowerCase() === name
  );
  return builtIn ? FOLDER_NAME_TAKEN : null;
}

/** What the busy line says: how many documents are still to move, once the server has said. */
export const renamingWords = (left) =>
  Number.isFinite(left) && left > 0 ? `Renaming… ${left} left` : 'Renaming…';

/** What the toast adds when some documents could not be moved. */
export function leftBehindWords(left) {
  if (!(left > 0)) return null;
  const count = left === 1 ? '1 document' : `${left} documents`;
  return `${count} stayed in the old folder, because the new folder already has one with the same title. Rename or move them by hand; the old folder is still there.`;
}

/**
 * Ask the server to rename a folder until it says it is done.
 *
 * @param {(route: string, body: object) => Promise<object>} post postJSON
 * @param {{ name: string, newName: string, onProgress?: (left: number) => void }} request
 * @returns {Promise<object>} the server's last answer (`done: true`)
 * @throws the server's refusal; it carries `partWay: true` when an earlier
 *   request of this rename had already been answered
 */
export async function renameUntilDone(post, { name, newName, onProgress }) {
  let idle = 0;
  let began = false;
  try {
    for (let asked = 0; asked < MAX_RENAME_REQUESTS && idle < MAX_IDLE_REQUESTS; asked += 1) {
      const answer = await post(FOLDER_RENAME_ROUTE, { name, newName });
      // Only an explicit "not done" asks again.
      if (answer?.done !== false) return answer;
      began = true;
      idle = answer.moved > 0 ? 0 : idle + 1;
      onProgress?.(answer.remaining);
    }
  } catch (error) {
    throw Object.assign(error, { partWay: began });
  }
  throw Object.assign(new Error('The rename did not finish.'), {
    code: 'RENAME_STALLED',
    partWay: true,
  });
}
