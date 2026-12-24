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
 *
 * WHICH FAILURES MEAN "NOTHING WAS CHANGED". Only a refusal the server made
 * on purpose before it wrote anything: an answer in the 400s that carries
 * the route's own code, a 403, or the bare 404 or 405 of a server that has
 * no rename route yet. Anything else (a 500, a lost connection, a timeout,
 * an answer that does not say `done`) may have come after the server began,
 * so the page reads the folders again and says the rename may have stopped
 * part-way, with how to finish it.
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
/** Added to a failure that may have come after the server began. It holds for a new name and for a change of capitals alike. */
export const PART_WAY =
  'The rename may have stopped part-way; nothing is lost. If the list now shows both names, or says "Rename not finished" under the folder, rename it to the same name again to finish.';
/** The line under a folder whose rename the server says is not finished. */
export const RENAME_NOT_FINISHED = 'Rename not finished: press rename and Save to finish.';

const REFUSALS = {
  FOLDER_EXISTS: FOLDER_NAME_TAKEN,
  FOLDER_BUILT_IN: 'A built-in folder cannot be renamed.',
  FOLDER_NOT_FOUND:
    'That folder is no longer there. Press Refresh to see the folders as they are now.',
  CONFLICT:
    'The folders were changed somewhere else at the same moment. Nothing was changed; try again.',
  FOLDER_LIMIT:
    'The vault already holds the most folders of your own it can, and a rename needs room for the new name while documents move. Remove an empty folder first. Nothing was changed.',
  FOLDER_RENAME_UNFINISHED:
    'An earlier rename into this folder has not finished. Press Save with the name as it is to finish that one, then rename the folder. Nothing was changed.',
  RENAME_STALLED: 'The documents could not all be moved this time.',
  RENAME_UNCLEAR: 'The server did not say whether the rename finished.',
};
const FAILED = 'The folder could not be renamed this time. Try again.';

/**
 * Did the server refuse before it wrote anything? Only then is "nothing was
 * changed" true (the header says why).
 */
export function nothingWasChanged(error) {
  const status = error?.status;
  if (!(status >= 400 && status < 500)) return false;
  return Boolean(error?.code) || status === 403 || renameRouteMissing(error);
}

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
 * @throws the server's refusal, or the failure; it carries `partWay: true`
 *   unless the server refused the very first request before writing
 *   anything (nothingWasChanged)
 */
export async function renameUntilDone(post, { name, newName, onProgress }) {
  let idle = 0;
  let began = false;
  try {
    for (let asked = 0; asked < MAX_RENAME_REQUESTS && idle < MAX_IDLE_REQUESTS; asked += 1) {
      const answer = await post(FOLDER_RENAME_ROUTE, { name, newName });
      if (answer?.done === true) return answer;
      began = true;
      // Neither done nor "not done": not an answer to trust, and not one to ask again on.
      if (answer?.done !== false) throw Object.assign(new Error(), { code: 'RENAME_UNCLEAR' });
      idle = answer.moved > 0 ? 0 : idle + 1;
      onProgress?.(answer.remaining);
    }
  } catch (error) {
    throw Object.assign(error, { partWay: began || !nothingWasChanged(error) });
  }
  throw Object.assign(new Error('The rename did not finish.'), {
    code: 'RENAME_STALLED',
    partWay: true,
  });
}
