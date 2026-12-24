/**
 * doc-vault/folder-rename-plan.js — renaming a folder of the owner's own
 * (owner request 2026-12-24), the pure half: what the folder record looks
 * like before, during and after a rename. folder-rename.js does the work.
 * Nothing here does I/O or logs.
 *
 * A RENAME TAKES THREE STEPS, because the documents carry the folder's name
 * and there can be many of them:
 *   1. the record learns the new name (planRename);
 *   2. the documents are moved, a bounded number per request;
 *   3. the record forgets the old name (finishedRows).
 * Between 1 and 3 the new folder's row carries a note, `renamedFrom`
 * (folder-notes.js): the exact names documents are still being moved out
 * of. The note is what lets the same request, sent again, carry on where
 * the last one stopped instead of being refused because "that name exists".
 *
 * TWO SHAPES.
 *   - A new name ("Tax" to "Bills"): the new row is put right after the old
 *     one, so both are folders while documents move and nothing is ever
 *     filed under a name that is not a folder. When the old row goes, the
 *     new one is in its place: the folder keeps its place in the order.
 *   - The same name spelled with other capitals ("tax" to "Tax"): it is one
 *     folder either way, so the row's name is changed where it stands and
 *     the note holds the earlier spelling.
 *
 * ONE RENAME AT A TIME PER FOLDER. A folder that an unfinished rename is
 * still moving documents INTO cannot itself be renamed to something else
 * (FOLDER_RENAME_UNFINISHED): finish the first rename, then rename again.
 * Otherwise the second rename would have to guess whether the first one's
 * documents come along. Naming such a folder with the name it has is how
 * the first rename is finished from the new folder's own row.
 */
import { MAX_OWN_FOLDERS, findFolder, sameFolderName } from './folders.js';
import {
  earlierSpellings,
  forgetInNotes,
  otherSources,
  renamedFrom,
  withNote,
} from './folder-notes.js';
import { Refusal } from './refusals.js';
import { FOLDER_EXISTS, FOLDER_LIMIT, FOLDER_NOT_FOUND } from './folder-routes.js';

export { renamedFrom };

export const RENAME_BUILT_IN = {
  status: 409,
  code: 'FOLDER_BUILT_IN',
  error: 'That folder comes with the vault and cannot be renamed.',
};
export const RENAME_UNFINISHED = {
  status: 409,
  code: 'FOLDER_RENAME_UNFINISHED',
  error:
    'An earlier rename into that folder has not finished. Finish it first: rename the old folder to the same name again. Nothing was changed.',
};
export const RENAME_LIMIT = {
  ...FOLDER_LIMIT,
  error: `The vault already holds ${MAX_OWN_FOLDERS} folders of your own, and a rename needs room for the new name while documents move. Remove an empty folder first. Nothing was changed.`,
};

/** The row of that folder, whatever its capitals, or null. */
export const rowNamed = (rows, name) =>
  rows.find((row) => typeof row?.name === 'string' && sameFolderName(row.name, name)) ?? null;

const unique = (names) => [...new Set(names)];

/** The same folder in another spelling: its row is renamed where it stands. */
function respelled(rows, from, target) {
  // Named as it is: nothing to change in the record; whatever its note still names is finished.
  if (from.name === target) return { rows, target, sources: renamedFrom(from) };
  if (otherSources(from).length > 0) throw new Refusal(RENAME_UNFINISHED);
  const sources = unique([...earlierSpellings(from), from.name]).filter((name) => name !== target);
  const row = withNote({ ...from, name: target }, sources);
  return { rows: rows.map((each) => (each === from ? row : each)), target, sources };
}

/** A new name: its row goes in right after the old one, which stays until the documents have moved. */
function alongside(rows, from, target) {
  if (otherSources(from).length > 0) throw new Refusal(RENAME_UNFINISHED);
  if (rows.length >= MAX_OWN_FOLDERS) throw new Refusal(RENAME_LIMIT);
  return inserted(rows, from, target);
}

/** The rows with the new name's row right after the old one, noting the old name and its earlier spellings. */
function inserted(rows, from, target) {
  const sources = unique([from.name, ...earlierSpellings(from)]);
  const at = rows.indexOf(from);
  const row = withNote({ ...from, name: target }, sources);
  return { rows: [...rows.slice(0, at + 1), row, ...rows.slice(at + 1)], target, sources };
}

/**
 * What a rename request does to the folder record.
 *
 * @param {object[]} rows the record's rows as stored
 * @param {string} wanted the folder to rename, in any capitals
 * @param {string} target the new name, already cleaned (cleanFolderName)
 * @returns {{ rows: object[], target: string, sources: string[] }} `rows` is
 *   the very array given when the record needs no change (a rename being
 *   carried on, or nothing to do); `sources` are the exact names to move
 *   documents out of, none when there is nothing to do
 * @throws {Refusal} FOLDER_NOT_FOUND, FOLDER_BUILT_IN, FOLDER_EXISTS,
 *   FOLDER_RENAME_UNFINISHED or FOLDER_LIMIT
 */
export function planRename(rows, wanted, target) {
  const from = rowNamed(rows, wanted);
  if (!from) throw new Refusal(findFolder(wanted) ? RENAME_BUILT_IN : FOLDER_NOT_FOUND);
  if (findFolder(target)) throw new Refusal(FOLDER_EXISTS);
  const to = rowNamed(rows, target);
  if (to === from) return respelled(rows, from, target);
  if (!to) return alongside(rows, from, target);
  // The new name is there already. That is this same rename, begun before, or it is another folder.
  if (!renamedFrom(to).includes(from.name)) throw new Refusal(FOLDER_EXISTS);
  return { rows, target: to.name, sources: renamedFrom(to) };
}

/**
 * The record with the new name put back. Another tab can remove the new
 * folder while it is still empty, in the moment between step 1 and the
 * first document moving; the documents moved since would then be filed
 * under a name that is no folder. The row goes back where it was, with its
 * note, and the rename is carried on by the next request.
 *
 * @param {object[]} rows the record's rows as stored now
 * @param {{ target: string, sources: string[] }} plan
 * @param {{ addedAt: string, addedBy: string|null }} stamp for a row made afresh
 */
export function restoredRows(rows, plan, stamp) {
  const from = rows.find(
    (row) => plan.sources.includes(row?.name) && !sameFolderName(row.name, plan.target)
  );
  if (from) return inserted(rows, from, plan.target).rows;
  const sources = plan.sources.filter((name) => name !== plan.target);
  return [...rows, withNote({ name: plan.target, ...stamp }, sources)];
}

/**
 * The record once the documents have moved: the old names are dropped, and
 * they come off EVERY row's note, not only the new folder's. A name in
 * `keep` still holds documents that could not be moved (the new folder
 * already has one with that title), so its folder stays a folder, it stays
 * on the note, and nothing is left filed under a name that is not a folder.
 *
 * @param {object[]} rows the record's rows as stored now
 * @param {{ target: string, sources: string[], keep: string[] }} done
 * @returns {object[]} the very `rows` given when there is nothing to change
 */
export function finishedRows(rows, { target, sources, keep }) {
  const kept = (name) => keep.some((held) => sameFolderName(held, name));
  const goes = (row) =>
    typeof row?.name === 'string' &&
    !sameFolderName(row.name, target) &&
    sources.includes(row.name) &&
    !kept(row.name);
  // A kept name stays noted: its documents are still waiting, and the same rename asked again takes them up.
  const forgotten = (name) => sources.includes(name) && !keep.includes(name);
  const noted = rows.some((row) => renamedFrom(row).some(forgotten));
  if (!noted && !rows.some(goes)) return rows;
  return forgetInNotes(
    rows.filter((row) => !goes(row)),
    forgotten
  );
}
