/**
 * The Doc Vault's folder rules for the page: which folders the rail shows,
 * what a folder of the owner's own may be called, and what a Category
 * pull-down offers. Pure functions, no React. The server's half, and the
 * rules these mirror, is functions/src/lib/doc-vault/folders.js; the server
 * is the rule, and this only spares a request it would refuse.
 *
 * A folder is a label a document carries (its category). The built-in ones
 * are always there; since 2026-12-24 the owner can add their own.
 */
import { categoriesOf } from './docVaultModel';

/** The server's limits on a folder the owner adds (its doc-vault/folders.js). */
export const MAX_OWN_FOLDERS = 30;
export const MAX_FOLDER_CHARS = 40;

const isFolderRow = (row) => typeof row?.name === 'string' && row.name !== '';

/**
 * The folder list a list answer carries, or null when it carries none. A
 * server from before the owner could add folders sends no `folders` field;
 * null is how the page knows, and it then offers the built-in categories and
 * no "New folder".
 * @returns {{ name: string, builtIn: boolean, count: number|null }[]|null}
 */
export function foldersFromAnswer(folders) {
  if (!Array.isArray(folders)) return null;
  return folders.filter(isFolderRow).map((row) => ({
    name: row.name,
    builtIn: row.builtIn !== false,
    count: Number.isFinite(row.count) ? row.count : null,
  }));
}

/**
 * The folders the page shows, in order: the server's list when it sent one
 * (the built-in categories, then the owner's own in the order added),
 * otherwise the built-in categories with the counts the list answered.
 * @param {{ folders?: object[]|null, counts?: Record<string, number>|null }} [list]
 */
export function foldersOf(list) {
  if (Array.isArray(list?.folders) && list.folders.length > 0) return list.folders;
  const counts = list?.counts;
  return categoriesOf(counts).map((name) => ({
    name,
    builtIn: true,
    count: counts ? (counts[name] ?? 0) : null,
  }));
}

/** The names a Category pull-down offers. */
export const folderNamesOf = (list) => foldersOf(list).map((folder) => folder.name);

/** Can this server keep a folder of the owner's own? Only one that answers the folder list. */
export const canAddFolders = (list) => Array.isArray(list?.folders);

const RESERVED_FOLDER_NAMES = ['trash', 'all documents'];

/**
 * One spelling for letters that look or mean the same (Unicode's NFKC form):
 * a full-width "Ｔａｘ" becomes "Tax", and an "é" typed as "e" plus an accent
 * becomes the single letter. The server does the same, so two folders can
 * never look identical on the rail and still be two.
 */
const oneSpelling = (value) => String(value ?? '').normalize('NFKC');
const folded = (name) => oneSpelling(name).trim().toLowerCase();
const sameName = (a, b) => folded(a) === folded(b);

/** Characters that are not shown at all: a zero-width space, a right-to-left override. */
const INVISIBLE = /\p{Cf}/u;

/** A folder name as the server keeps it: one spelling, trimmed, runs of spaces made one. */
export const tidyFolderName = (value) => oneSpelling(value).replace(/\s+/g, ' ').trim();

/**
 * The folder name's checks, in order: each answers its problem, or nothing
 * when it holds. `typed` is the name as typed, before it is tidied, because
 * tidying would hide a line break or a tab.
 */
const FOLDER_CHECKS = [
  (name) => !name && 'Give the folder a name.',
  (name) =>
    name.length > MAX_FOLDER_CHARS &&
    `A folder name can be at most ${MAX_FOLDER_CHARS} characters.`,
  (_name, _folders, typed) =>
    /[\u0000-\u001f\u007f]/.test(typed) && 'A folder name cannot hold a line break or a tab.',
  (_name, _folders, typed) =>
    INVISIBLE.test(typed) && 'A folder name cannot hold invisible characters. Type the name again.',
  (name) =>
    RESERVED_FOLDER_NAMES.includes(folded(name)) && 'That name is already used by the page.',
  (name, folders) =>
    folders.some((folder) => sameName(folder.name, name)) &&
    'There is already a folder with that name.',
  (name, folders) =>
    folders.filter((folder) => !folder.builtIn).length >= MAX_OWN_FOLDERS &&
    `The vault can hold at most ${MAX_OWN_FOLDERS} folders of your own. Remove an empty one first.`,
];

/**
 * The plain-words reason a folder cannot be added, or null. The server checks
 * the same things again; this saves the round trip.
 * @param {string} value What is typed.
 * @param {{ name: string, builtIn: boolean }[]} folders The folders there are now.
 */
export function folderNameProblem(value, folders = []) {
  const typed = String(value ?? '');
  const name = tidyFolderName(typed);
  return FOLDER_CHECKS.reduce((found, check) => found || check(name, folders, typed), null) || null;
}

/**
 * The rail's folders while Trash is shown. Trash's list answer names every
 * folder too, but its counts are Trash's, so only the names are taken from
 * it: a folder added while Trash is shown appears (empty, as a new folder
 * is), one removed goes, and every other folder keeps the count the vault
 * last answered. Answers `kept` itself when the names are the same, so the
 * page has nothing to draw again.
 * @param {{ name: string, builtIn: boolean, count: number|null }[]|null} kept
 *   The folders as the vault last answered them.
 * @param {{ name: string, builtIn: boolean }[]|null} inTrash The folders
 *   Trash's answer names; null from a server that sends none.
 */
export function foldersWhileInTrash(kept, inTrash) {
  if (!Array.isArray(inTrash) || !Array.isArray(kept)) return kept;
  const same =
    inTrash.length === kept.length && inTrash.every((row, at) => row.name === kept[at].name);
  if (same) return kept;
  const counts = new Map(kept.map((row) => [row.name, row.count]));
  return inTrash.map(({ name, builtIn }) => ({ name, builtIn, count: counts.get(name) ?? 0 }));
}

/**
 * What a Category pull-down offers for one document: the folders there are,
 * and the document's own category first when it is not one of them. A folder
 * can be removed in the instant a document is being filed in it; that
 * document must still show where it is, save, and be filed somewhere else.
 * @param {string[]} categories The folders there are now.
 * @param {string} [current] The category the document carries.
 */
export function categoryOptions(categories, current) {
  if (!current || categories.includes(current)) return categories;
  return [current, ...categories];
}
