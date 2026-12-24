/**
 * doc-vault/folders.js — the folders the owner adds to the Doc Vault (owner
 * request 2026-12-24), the pure half: what a folder name may be, and the one
 * list of folders a document can be filed in.
 *
 * A FOLDER IS A CATEGORY THE OWNER NAMED. The vault ships with a fixed list
 * of categories (limits.js CATEGORIES), which the page shows as folders. The
 * owner can add more of their own. A document is filed in one by carrying its
 * name in `category`, exactly as it carries a built-in one, so nothing about
 * a document changes shape.
 *
 * THE NAMES ARE KEPT IN ONE RECORD (folder-store.js), in the order they were
 * added. A built-in folder is never in that record and can never be removed
 * or renamed. A folder of the owner's own can be renamed (folder-rename.js).
 *
 * A FOLDER NAME IS THE OWNER'S PRIVATE DATA. It is never logged and never put
 * in an audit row (auditCategory below writes a fixed word in its place).
 * Nothing here does I/O or logs.
 */
import { CATEGORIES, fail, hasControlCharacter } from './limits.js';

/** The most folders the owner can add, beside the built-in ones. */
export const MAX_OWN_FOLDERS = 30;
export const MAX_FOLDER_CHARS = 40;

/** Names the page already uses for something that is not a folder. */
const RESERVED_NAMES = Object.freeze(['trash', 'all documents']);

/**
 * One spelling for letters that look or mean the same (Unicode's NFKC form):
 * a full-width "Ｔａｘ" becomes "Tax", and an "é" typed as "e" plus an accent
 * becomes the single letter. Without it two folders could look identical on
 * the rail and still be two.
 */
const oneSpelling = (name) => String(name ?? '').normalize('NFKC');

/** A name as it is compared: one spelling, trimmed, capitals ignored. */
const folded = (name) => oneSpelling(name).trim().toLowerCase();

/** Are these two spellings of one folder name? Capitals do not make a name different. */
export const sameFolderName = (a, b) => folded(a) === folded(b);

/** Characters that are not shown at all: a zero-width space, a right-to-left override. */
const INVISIBLE = /\p{Cf}/u;

/**
 * A folder name as it is kept: one line, spaces collapsed, 1 to 40
 * characters, no control or invisible characters, in one spelling
 * (oneSpelling), and not a name the page uses already.
 *
 * @param {unknown} value
 * @returns {string}
 * @throws {DocVaultInputError} with the rule the name broke, never the name
 */
export function cleanFolderName(value) {
  if (typeof value !== 'string') fail('name is required: what to call the folder.');
  if (hasControlCharacter(value, { allowLayout: false })) {
    fail('A folder name cannot hold control characters.');
  }
  if (INVISIBLE.test(value)) {
    fail('A folder name cannot hold invisible characters. Type the name again.');
  }
  const name = oneSpelling(value).replace(/\s+/g, ' ').trim();
  if (!name) fail('name is required: what to call the folder.');
  if (name.length > MAX_FOLDER_CHARS) {
    fail(`A folder name can be at most ${MAX_FOLDER_CHARS} characters.`);
  }
  if (RESERVED_NAMES.includes(folded(name))) {
    fail('That name is already used by the page. Choose another name.');
  }
  return name;
}

/** The folder names in a stored record, in the order added; [] for no record or a damaged one. */
export function ownFolderNames(record) {
  const rows = Array.isArray(record?.folders) ? record.folders : [];
  return rows.map((row) => row?.name).filter((name) => typeof name === 'string' && name !== '');
}

/** Every folder a document can be filed in: the built-in ones, then the owner's in the order added. */
export const allFolderNames = (own = []) => [...CATEGORIES, ...own];

/** The folder of that name in the spelling it is kept in, or null. Capitals do not matter. */
export function findFolder(value, own = []) {
  const wanted = folded(value);
  return allFolderNames(own).find((name) => folded(name) === wanted) ?? null;
}

export const isBuiltInFolder = (name) => CATEGORIES.includes(name);

/**
 * The folder list an answer carries: built-in first, then the owner's, each
 * marked, with how many of the counted documents it holds.
 *
 * A folder whose rename has not finished (folder-notes.js) is marked
 * `renaming: true`, and its count includes the documents still filed under
 * an earlier spelling of its own name: they are in this folder, and no
 * other row counts them.
 *
 * @param {string[]} own the owner's folder names, in the order added
 * @param {Map<string, number>} [counts] documents by folder name; omit for a list without counts
 * @param {Map<string, string[]>} [notes] each folder's unfinished-rename note (folderNotes)
 */
export function folderList(own, counts, notes) {
  return allFolderNames(own).map((name) => {
    const note = notes?.get(name) ?? [];
    const spellings = [name, ...note.filter((from) => sameFolderName(from, name))];
    return {
      name,
      builtIn: isBuiltInFolder(name),
      ...(counts ? { count: spellings.reduce((sum, each) => sum + (counts.get(each) ?? 0), 0) } : {}),
      ...(note.length > 0 ? { renaming: true } : {}),
    };
  });
}

/**
 * The exact category values a folder's documents may carry: its name, and
 * the earlier spellings an unfinished rename still has documents under.
 */
export const folderSpellings = (name, notes) => [
  name,
  ...(notes?.get(name) ?? []).filter((from) => sameFolderName(from, name)),
];

/**
 * What an audit row says for a document's folder: a built-in name as it is,
 * and a fixed word for one the owner named, so the name is never written.
 */
export const auditCategory = (category) => {
  if (!category) return null;
  return isBuiltInFolder(category) ? category : 'own folder';
};

/** The sentence a category that is no folder is refused with. It names the built-in ones only. */
export const UNKNOWN_CATEGORY = `category must be one of: ${CATEGORIES.join(', ')}, or a folder you added.`;
