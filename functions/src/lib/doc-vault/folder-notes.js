/**
 * doc-vault/folder-notes.js — the note an unfinished rename leaves on a
 * folder's row in the folder record (folder-rename-plan.js says how a rename
 * works). Pure: no I/O, no logs, and it imports only the name rules, so the
 * routes, the store and the plan can all read it.
 *
 * THE NOTE. While a rename is moving documents, the row of the NEW name
 * carries `renamedFrom`: the exact names documents are still filed under.
 * Two kinds of name can be on it:
 *   - an EARLIER SPELLING of the row's own name ("tax" on the row "Tax"):
 *     there is no other row for it, so documents under that spelling belong
 *     to this folder, are counted with it, and stop it being removed;
 *   - ANOTHER FOLDER's name ("Tax" on the row "Bills"): that folder still
 *     has its own row until its documents have moved.
 *
 * A NOTE NEVER OUTLIVES ITS REASON. When a name stops being a rename's
 * source (the rename finished, the old folder was removed, or a folder of
 * that name was added afresh) it is taken off EVERY row's note
 * (forgetInNotes), so a folder added later under an old name is never taken
 * for part of an old rename.
 */
import { sameFolderName } from './folders.js';

/** The names a row's unfinished rename is still moving documents out of. */
export const renamedFrom = (row) =>
  Array.isArray(row?.renamedFrom)
    ? row.renamedFrom.filter((name) => typeof name === 'string' && name !== '')
    : [];

/** The noted names that are this same folder in an earlier spelling. */
export const earlierSpellings = (row) =>
  renamedFrom(row).filter((name) => sameFolderName(name, row.name));

/** The noted names that are other folders: an unfinished rename INTO this row. */
export const otherSources = (row) =>
  renamedFrom(row).filter((name) => !sameFolderName(name, row.name));

/** The row with this note; with no note at all when there are no names. */
export function withNote(row, names) {
  const rest = { ...row };
  delete rest.renamedFrom;
  return names.length > 0 ? { ...rest, renamedFrom: names } : rest;
}

/** Every row's note without the names `isGone` picks. A row whose note does not change is handed back as it is. */
export function forgetInNotes(rows, isGone) {
  return rows.map((row) => {
    if (!row || !('renamedFrom' in row)) return row;
    const kept = renamedFrom(row).filter((name) => !isGone(name));
    const same = Array.isArray(row.renamedFrom) && kept.length === row.renamedFrom.length;
    return same ? row : withNote(row, kept);
  });
}

/** Each folder's note by its name, for the folder list an answer carries (folders.js folderList). */
export const folderNotes = (rows) =>
  new Map(
    (Array.isArray(rows) ? rows : [])
      .filter((row) => typeof row?.name === 'string' && row.name !== '')
      .map((row) => [row.name, renamedFrom(row)])
  );
