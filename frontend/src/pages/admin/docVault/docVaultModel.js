/**
 * The Doc Vault page's shared words and small pure functions (route
 * /admin/doc-vault, owner request 2026-10-26). The server half, and the rules
 * these mirror, is functions/src/lib/doc-vault/model.js; the API is the rule,
 * and this only spares a request the API would refuse.
 */

export const DOC_VAULT_ROUTE = 'cms/doc-vault';
export const UPLOAD_ROUTE = 'cms/doc-vault/upload';
export const docRoute = (id) => `${DOC_VAULT_ROUTE}/${encodeURIComponent(id)}`;
export const versionRoute = (id, version) =>
  `${docRoute(id)}/versions/${encodeURIComponent(version)}`;
export const restoreVersionRoute = (id) => `${docRoute(id)}/restore-version`;
export const untrashRoute = (id) => `${docRoute(id)}/untrash`;
export const trashListRoute = `${DOC_VAULT_ROUTE}?view=trash`;
/** Add a folder of the owner's own. The name travels in the body, never in the address. */
export const FOLDERS_ROUTE = `${DOC_VAULT_ROUTE}/folders`;
/** Remove an empty folder of the owner's own; the name is in the body here too. */
export const FOLDER_REMOVE_ROUTE = `${FOLDERS_ROUTE}/remove`;
/** Ask for short notes about a document's stored file. Nothing is saved by it. */
export const notesRoute = (id) => `${docRoute(id)}/notes`;

/** The lowest role the page and every route behind it need. */
export const DOC_VAULT_MIN_ROLE = 'publisher';

/** The line that stays at the top of the page. Word for word as the owner asked. */
export const PRIVATE_BANNER =
  'Private. Only signed-in admins see this. Never shown on the public site.';

export const CATEGORIES = Object.freeze([
  'Template',
  'Application',
  'Letter',
  'Agreement',
  'Certificate',
  'Invoice',
  'Evidence',
  'Image',
  'Notes',
  'Reference',
  'Other',
]);
export const DEFAULT_CATEGORY = 'Other';

/**
 * The categories a select may offer: the ones the live server counts in its
 * list answer, in this page's order, so one it does not know yet is never
 * sent to it. Before a list has been read, all of them.
 * @param {Record<string, number>} [counts]
 */
export function categoriesOf(counts) {
  const known = CATEGORIES.filter((name) => Object.hasOwn(counts ?? {}, name));
  return known.length > 0 ? known : CATEGORIES;
}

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
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
/** A folder name as the server keeps it: trimmed, runs of spaces made one. */
export const tidyFolderName = (value) =>
  String(value ?? '')
    .replace(/ +/g, ' ')
    .trim();

/** The folder name's checks, in order: each answers its problem, or nothing when it holds. */
const FOLDER_CHECKS = [
  (name) => !name && 'Give the folder a name.',
  (name) =>
    name.length > MAX_FOLDER_CHARS &&
    `A folder name can be at most ${MAX_FOLDER_CHARS} characters.`,
  (name) =>
    /[\u0000-\u001f\u007f]/.test(name) && 'A folder name cannot hold a line break or a tab.',
  (name) =>
    RESERVED_FOLDER_NAMES.includes(name.toLowerCase()) && 'That name is already used by the page.',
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
  const name = tidyFolderName(value);
  return FOLDER_CHECKS.reduce((found, check) => found || check(name, folders), null) || null;
}

export const MAX_TITLE_CHARS = 200;
export const MAX_TAGS = 12;
export const MAX_TAG_CHARS = 40;
export const MAX_LINK_CHARS = 500;
export const MAX_BODY_BYTES = 256 * 1024;
/** A file: the text and room for its front matter (functions/src/lib/doc-vault/markdown.js). */
export const MAX_FILE_BYTES = MAX_BODY_BYTES + 16 * 1024;
export const KEPT_VERSIONS = 10;
/** The most documents the list returns (functions/src/lib/doc-vault/handlers.js MAX_LISTED_DOCUMENTS). */
export const LIST_LIMIT = 500;
export const TRASH_DAYS = 30;

/** The four endings whose text becomes a document to read and copy; any other file is kept as it is. */
export const isTextUpload = (name) => /\.(md|markdown|txt|text)$/i.test(String(name ?? ''));

// ── sizes and dates ────────────────────────────────────────────────────────

/** UTF-8 size of a text, as the API counts it. */
export const byteLength = (text) => new TextEncoder().encode(String(text ?? '')).length;

/** `532 bytes`, `12.3 KB`. */
export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const kb = n / 1024;
  return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
}

/** `Oct 26, 2026`, or `Oct 26, 2026, 12:03 PM` with `withTime`; '' when there is no date. */
export function formatWhen(value, { withTime = false } = {}) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

// ── the link ───────────────────────────────────────────────────────────────

/**
 * Is this a link the page may show as one: https, or a route of this admin?
 * The same rule as the API, so a stored link cannot run script when clicked.
 */
export function isSafeLink(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_LINK_CHARS) return false;
  if (/[\u0000-\u001f\u007f ]/.test(value)) return false;
  return value.startsWith('/') ? isSafeAdminPath(value) : isSafeHttps(value);
}

/** "/admin" or a page under it, with no backslash or doubled slash to escape it. */
function isSafeAdminPath(value) {
  if (value !== '/admin' && !value.startsWith('/admin/')) return false;
  return !value.includes('\\') && !value.includes('//');
}

/** An https address with a host and no user name or password in it. */
function isSafeHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export const isAdminRoute = (value) => typeof value === 'string' && value.startsWith('/');

// ── the form ───────────────────────────────────────────────────────────────

export const emptyForm = (category = DEFAULT_CATEGORY) => ({
  title: '',
  category,
  tags: '',
  body: '',
  relatedLink: '',
  fileRecord: false,
});

/** A stored document as the form shows it: tags on one comma-separated line. */
export const formFromDocument = (doc) => ({
  title: doc.title ?? '',
  category: doc.category ?? DEFAULT_CATEGORY,
  tags: (doc.tags ?? []).join(', '),
  body: doc.body ?? '',
  relatedLink: doc.relatedLink ?? '',
  // A stored file: its text is optional (formProblem). Never sent.
  fileRecord: doc.fileRecord === true,
});

/** The comma-separated tag line as a list: trimmed, no leading #, no repeats. */
export function parseTags(line) {
  const seen = new Set();
  const tags = [];
  for (const part of String(line ?? '').split(',')) {
    let tag = part.trim();
    while (tag.startsWith('#')) tag = tag.slice(1);
    tag = tag.trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

/** What the API takes: exactly the five editable fields. */
export const payloadFromForm = (form) => ({
  title: form.title.trim(),
  category: form.category,
  tags: parseTags(form.tags),
  body: form.body,
  relatedLink: form.relatedLink.trim() || null,
});

/** Has the form changed from the one it started as? */
export const isDirty = (form, original) =>
  ['title', 'category', 'tags', 'body', 'relatedLink'].some((key) => form[key] !== original[key]);

/** The form's checks, in order: each answers its problem, or nothing when it holds. */
const FORM_CHECKS = [
  (form) => !form.title.trim() && 'Give the document a title.',
  (form) =>
    form.title.trim().length > MAX_TITLE_CHARS &&
    `The title can be at most ${MAX_TITLE_CHARS} characters.`,
  (form, categories) => !categories.includes(form.category) && 'Choose a category.',
  (form) => !form.fileRecord && !form.body.trim() && 'The document has no text yet.',
  (form) =>
    byteLength(form.body) > MAX_BODY_BYTES &&
    `The text is over ${MAX_BODY_BYTES / 1024} KB, the most a document can hold.`,
  (form) =>
    parseTags(form.tags).length > MAX_TAGS && `A document can have at most ${MAX_TAGS} tags.`,
  (form) =>
    parseTags(form.tags).some((tag) => tag.length > MAX_TAG_CHARS) &&
    `A tag can be at most ${MAX_TAG_CHARS} characters.`,
  (form) => {
    const link = form.relatedLink.trim();
    return (
      Boolean(link && !isSafeLink(link)) &&
      'The link must be an https address, or a page of this admin that starts with /admin/.'
    );
  },
];

/**
 * The plain-words reason the form cannot be saved yet, or null. The API checks
 * the same things again; this saves the round trip.
 */
export function formProblem(form, categories = CATEGORIES) {
  // Stops at the first problem, in the order the form shows its fields.
  return FORM_CHECKS.reduce((found, check) => found || check(form, categories), null) || null;
}

// ── the list ───────────────────────────────────────────────────────────────

export const EMPTY_FILTERS = Object.freeze({ q: '', category: '', tag: '', type: '' });

/**
 * The groups the Type filter offers. A text document is one typed or pasted
 * here; every other group is a stored file, by the kind its name says
 * (attachmentsModel.js FILE_KINDS).
 */
export const TYPE_GROUPS = Object.freeze([
  Object.freeze({ id: 'text', label: 'Text documents' }),
  Object.freeze({ id: 'pdf', label: 'PDF files' }),
  Object.freeze({ id: 'office', label: 'Word, Excel and PowerPoint' }),
  Object.freeze({ id: 'image', label: 'Pictures' }),
  Object.freeze({ id: 'other', label: 'Other files' }),
]);

const GROUP_OF_KIND = Object.freeze({
  pdf: 'pdf',
  docx: 'office',
  xlsx: 'office',
  pptx: 'office',
  png: 'image',
  jpg: 'image',
  gif: 'image',
  webp: 'image',
  heic: 'image',
});

/**
 * The stored files by the document that holds each, from the vault's file
 * list (`cms/doc-vault/files`). An empty map when that list could not be
 * read: a stored file then shows as "Stored file" with no size.
 * @param {object[]} [files]
 * @returns {Map<string, object[]>}
 */
export function filesByDocument(files) {
  const map = new Map();
  for (const file of files ?? []) {
    if (!map.has(file.documentId)) map.set(file.documentId, []);
    map.get(file.documentId).push(file);
  }
  return map;
}

/**
 * The file a stored-file document was made to hold, when the file list names
 * it: the first one added. A file attached to the document later is not the
 * one the row describes. This is also the first file the document's own
 * attachment list answers (oldest first), which a row falls back to.
 */
export function fileOf(doc, byDocument) {
  if (!doc.fileRecord) return null;
  const held = byDocument?.get(doc.id) ?? [];
  return held.reduce(
    (first, file) =>
      !first || String(file.addedAt ?? '') < String(first.addedAt ?? '') ? file : first,
    null
  );
}

/** Which Type group a document is in. A stored file of unknown kind is "other". */
export function typeGroupOf(doc, byDocument) {
  if (!doc.fileRecord) return 'text';
  return GROUP_OF_KIND[fileOf(doc, byDocument)?.kind] ?? 'other';
}

/** The size a row shows and sorts by: the text's, or the stored file's when it is known. */
export function sizeOf(doc, byDocument) {
  if (!doc.fileRecord) return doc.bodyBytes ?? 0;
  return fileOf(doc, byDocument)?.bytes ?? null;
}

/** The documents that match the search words, category, tag and type; all four may be empty. */
export function filterDocuments(
  documents,
  { q = '', category = '', tag = '', type = '' } = {},
  byDocument
) {
  const words = q.trim().toLowerCase();
  const wantedTag = tag.trim().toLowerCase();
  return documents.filter((doc) => {
    if (category && doc.category !== category) return false;
    if (wantedTag && !(doc.tags ?? []).some((t) => t.toLowerCase() === wantedTag)) return false;
    if (type && typeGroupOf(doc, byDocument) !== type) return false;
    if (!words) return true;
    return [doc.title, doc.category, ...(doc.tags ?? [])].some((text) =>
      String(text ?? '')
        .toLowerCase()
        .includes(words)
    );
  });
}

export const anyFilter = (filters) =>
  Boolean(filters.q.trim() || filters.category || filters.tag || filters.type);

/** The orders the list can be put in. The first is the order the API answers in. */
export const SORTS = Object.freeze([
  Object.freeze({ id: 'newest', label: 'Newest first' }),
  Object.freeze({ id: 'oldest', label: 'Oldest first' }),
  Object.freeze({ id: 'name', label: 'Name, A to Z' }),
  Object.freeze({ id: 'size', label: 'Largest first' }),
]);
export const DEFAULT_SORT = 'newest';

const when = (doc) => Date.parse(doc.updatedAt ?? '') || 0;
const byName = (a, b) =>
  String(a.title ?? '').localeCompare(String(b.title ?? ''), undefined, { sensitivity: 'base' });

/** A copy of the documents in the order asked for; an unknown order is newest first. */
export function sortDocuments(documents, sort = DEFAULT_SORT, byDocument) {
  const size = (doc) => sizeOf(doc, byDocument) ?? -1;
  const orders = {
    newest: (a, b) => when(b) - when(a),
    oldest: (a, b) => when(a) - when(b),
    name: byName,
    size: (a, b) => size(b) - size(a) || byName(a, b),
  };
  return [...documents].sort(orders[sort] ?? orders.newest);
}

// The plain-text copy and the upload lines live in their own modules.
export { markdownToPlainText } from './plainText';
export { describeUploadResult, summarizeBatch } from './uploadSummary';
