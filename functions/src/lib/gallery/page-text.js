/**
 * Whether a page names a gallery file in its TEXT.
 *
 * The other checks before a delete compare whole addresses in image fields.
 * A picture can also sit in the middle of an article: the gallery's "Copy
 * Markdown" button is made for that, and older articles name a file of the
 * old Google storage, which the site now draws from the same public copy
 * (legacy-storage.js). So the text is searched for the file's path, however
 * the address around it is spelled.
 *
 * Two questions:
 *   - `articlesNamingInText`: which live pages have it in their text? They
 *     are listed as uses, so the owner is warned. A delete never rewrites an
 *     article's text; the file is kept for it instead.
 *   - `pageTextNamesFile`: may the file be deleted? Reads the whole document,
 *     in the trash or not, because a page can be restored. A read that fails
 *     counts as "yes" (file-addresses.js), so the file is kept.
 */
import { SQL_NOT_SOFT_DELETED } from '../public-read-rules.js';
import { ALL_BODY_FIELDS } from '../cms/copied-source-document.js';
import { anyDocumentNames, queryEachAddress } from './file-addresses.js';
import { olderRecordUsesImage } from './legacy-blogs.js';
import { COPIED_PRIVATE_FOLDERS, legacyAddress } from './legacy-storage.js';

export const PAGE_HOLDING_QUERY = 'SELECT TOP 1 c.id FROM c WHERE RegexMatch(ToString(c), @u)';

/** The fields an article's text is written in, and those it is drawn from. */
const TEXT_FIELDS = Object.freeze([
  ...new Set([...ALL_BODY_FIELDS, 'contentMarkdown', 'contentHtml', 'overview', 'overviewHtml', 'sidebarContent']),
]);

/** How many articles one picture's "used by" list names from their text. */
export const TEXT_USE_LIMIT = 5;

export const TEXT_USES_QUERY =
  `SELECT TOP ${TEXT_USE_LIMIT} c.id, c.title, c.Title FROM c WHERE ${SQL_NOT_SOFT_DELETED} AND (` +
  `${TEXT_FIELDS.map((field) => `RegexMatch(c.${field}, @u)`).join(' OR ')})`;

/** A slash as an address, an old Google address (`%2F`) or a stored text (`\/`) writes it. */
const SLASH = '(?:\\\\?/|%2[Ff])';
/** Any run of characters that is not a plain letter, digit, `-` or `/`, however it is encoded. */
const SPECIAL = '(?:%[0-9A-Fa-f]{2}|&[a-z0-9#]+;|\\\\u[0-9A-Fa-f]{4}|[^A-Za-z0-9/-])+';

/**
 * A pattern that finds a file's path in a text. Letters, digits, `-` and `.`
 * must be there as they are. Everything else in a name (a space, a bracket,
 * `&`, `_`) matches any special character: a text may write it encoded, and
 * the public copy of an old file has `_` in its place (legacy-storage.js).
 * Wider than exact on purpose, because a match only keeps a file.
 */
const patternOf = (path) =>
  path
    .split('/')
    .map((part) => part.replace(/[^A-Za-z0-9.-]+|\./g, (found) => (found === '.' ? '\\.' : SPECIAL)))
    .join(SLASH);

/**
 * The paths one stored file can have in an address: its own, and the one it
 * had in the old Google storage, which had the folder but not the container
 * for `COPIED_PRIVATE_FOLDERS`, and `database/` in front of the family.
 */
function pathsInText(path) {
  const [container, folder, ...rest] = path.split('/');
  if (rest.length > 0 && COPIED_PRIVATE_FOLDERS.has(folder)) return [[folder, ...rest].join('/')];
  return folder === 'database' && rest.length > 0
    ? [path, ['database', container, ...rest].join('/')]
    : [path];
}

/**
 * The patterns to look for in a text, for every path the file is stored
 * under and the path in an old Google address. An address this site does not
 * store gives none: its file is not ours to delete.
 *
 * @param {{ imageUrl: string, storagePaths: string[] }} file from `describeFile`
 */
export function textPatternsOf(file) {
  const old = legacyAddress(file.imageUrl)?.path;
  const paths = [...file.storagePaths.flatMap(pathsInText), ...(old ? [old] : [])];
  return [...new Set(paths.map(patternOf))];
}

/** Whether any page, in the trash or not, holds the file anywhere in it. */
export const pageTextNamesFile = (store, file) =>
  anyDocumentNames(store, 'content', PAGE_HOLDING_QUERY, textPatternsOf(file));

/** Whether an older record names the file, in an image field (legacy-blogs.js) or anywhere in its text. */
export async function olderRecordNamesFile(store, file) {
  if (await olderRecordUsesImage(store, file.addresses)) return true;
  return anyDocumentNames(store, 'blogs', PAGE_HOLDING_QUERY, textPatternsOf(file));
}

/**
 * The live articles with the picture in their text, as entries of a "used
 * by" list. `otherRecord` is the mark for a use the delete does not change
 * and keeps the file for (picked-image-stores.js), which is what happens
 * here. A failed read throws, like the list of pages it is shown beside.
 */
export async function articlesNamingInText(store, file) {
  if (typeof store?.queryDocs !== 'function') return [];
  const rows = await queryEachAddress(store, 'content', TEXT_USES_QUERY, textPatternsOf(file));
  return rows.slice(0, TEXT_USE_LIMIT).map((row) => ({
    id: `page-text/${row.id}`,
    title: `The text of "${row.title || row.Title || 'an untitled page'}"`,
    status: '',
    type: '',
    field: 'not changed',
    otherRecord: true,
  }));
}
