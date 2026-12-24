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
 * Between 1 and 3 the new folder's row carries a note, `renamedFrom`: the
 * exact names documents are still being moved out of. The note is what lets
 * the same request, sent again, carry on where the last one stopped instead
 * of being refused because "that name exists".
 *
 * TWO SHAPES.
 *   - A new name ("Tax" to "Bills"): the new row is put right after the old
 *     one, so both are folders while documents move and nothing is ever
 *     filed under a name that is not a folder. When the old row goes, the
 *     new one is in its place: the folder keeps its place in the order.
 *   - The same name spelled with other capitals ("tax" to "Tax"): it is one
 *     folder either way, so the row's name is changed where it stands and
 *     the note holds the earlier spelling.
 */
import { findFolder, sameFolderName } from './folders.js';
import { Refusal } from './refusals.js';
import { FOLDER_EXISTS, FOLDER_NOT_FOUND } from './folder-routes.js';

export const RENAME_BUILT_IN = {
  status: 409,
  code: 'FOLDER_BUILT_IN',
  error: 'That folder comes with the vault and cannot be renamed.',
};

/** The names a row's unfinished rename is still moving documents out of. */
export const renamedFrom = (row) =>
  Array.isArray(row?.renamedFrom)
    ? row.renamedFrom.filter((name) => typeof name === 'string' && name !== '')
    : [];

const rowNamed = (rows, name) =>
  rows.find((row) => typeof row?.name === 'string' && sameFolderName(row.name, name)) ?? null;

const unique = (names) => [...new Set(names)];

/** A row without its rename note. */
function withoutNote(row) {
  const rest = { ...row };
  delete rest.renamedFrom;
  return rest;
}

/** The same folder in another spelling: its row is renamed where it stands. */
function respelled(rows, from, target) {
  const sources = unique([...renamedFrom(from), from.name]).filter((name) => name !== target);
  if (from.name === target) return { rows, target, sources };
  const row = { ...from, name: target, renamedFrom: sources };
  return { rows: rows.map((each) => (each === from ? row : each)), target, sources };
}

/** A new name: its row goes in right after the old one, which stays until the documents have moved. */
function alongside(rows, from, target) {
  const sources = unique([from.name, ...renamedFrom(from)]);
  const at = rows.indexOf(from);
  const row = { ...withoutNote(from), name: target, renamedFrom: sources };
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
 * @throws {Refusal} FOLDER_NOT_FOUND, FOLDER_BUILT_IN or FOLDER_EXISTS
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
 * The record once the documents have moved: the old names are dropped and
 * the note comes off the new one. A name in `keep` still holds documents
 * that could not be moved (the new folder already has one with that title),
 * so it stays a folder and nothing is left filed under a name that is not.
 *
 * @param {object[]} rows the record's rows as stored now
 * @param {{ target: string, sources: string[], keep: string[] }} done
 * @returns {object[]} the very `rows` given when there is nothing to change
 */
export function finishedRows(rows, { target, sources, keep }) {
  const goes = (row) =>
    row?.name !== target && sources.includes(row?.name) && !keep.includes(row?.name);
  const noted = rows.some((row) => row?.name === target && 'renamedFrom' in row);
  if (!noted && !rows.some(goes)) return rows;
  return rows
    .filter((row) => !goes(row))
    .map((row) => (row?.name === target ? withoutNote(row) : row));
}
