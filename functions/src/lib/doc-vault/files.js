/**
 * doc-vault/files.js — the Doc Vault as a file store: a file kept as a
 * document of its own, and the list of every file, which other Pages pick
 * from (the Ambassador application window is the first).
 *
 *   GET  cms/doc-vault/files   every file of every document not in Trash, and
 *                              (`documents`) every text document not in Trash
 *   POST cms/doc-vault/files   one file { filename, dataBase64, title?, category?, tags? }
 *
 * A FILE RECORD is an ordinary document with no text and one attached file, so
 * it has a title, a category, tags, versions, Trash and Delete forever like
 * any other, and the file is read, downloaded and removed by the attachment
 * routes (attachments.js). `fileRecord: true` marks it, and is what lets its
 * text stay empty when its title or tags are edited.
 *
 * THE SAME FILE TWICE IS ONE FILE. Its bytes are fingerprinted (SHA-256), and
 * a file already in the vault answers `already_stored` with the one that is
 * there, once its bytes are seen to be (a removal cut short can leave a name
 * with no bytes). Two uploads of one file at the same moment can both be kept;
 * the owner removes one. A different file whose title is taken is numbered, "Title (2)": a
 * second agreement is another paper, not a new version of the first.
 *
 * A Page that uses a file keeps the two ids, never a copy of the bytes. Audit
 * rows hold ids, the kind and the size, as everywhere in the vault.
 *
 * THE LIST ALSO NAMES THE TEXT DOCUMENTS. `documents` holds every document
 * that is not in Trash and is not a file record, as its list row (title,
 * category, tags, size; never the text), so a Page can offer a pasted letter
 * beside a stored file. A Page keeps `{ documentId }` alone for one of those
 * (ambassador/fields.js cleanVaultRef). A browser reads the presence of
 * `documents` as "this server can keep a reference to a text document"; an
 * older server sends no such key.
 */
import { recordMutationAudit } from '../audit.js';
import {
  ATTACHMENT_CONTAINER,
  MAX_ATTACHMENT_BYTES,
  toAttachmentView,
} from './attachment-file.js';
import {
  auditFile,
  readUploadedFile,
  refuseIfDocumentWent,
  storeFile,
} from './attachments.js';
import { listAllAttachmentItems } from './attachment-store.js';
import { auditCategory, folderList } from './folders.js';
import { readFolders, readOwnFolders } from './folder-store.js';
import {
  CONTAINER,
  DEFAULT_CATEGORY,
  DOC_TYPES,
  MAX_TITLE_CHARS,
  SOURCES,
  adminIdOf,
  dedupeKeyOf,
  normalizeVaultTitle,
  toSummary,
  validateFields,
} from './model.js';
import { TITLE_TAKEN, json, refuseIf } from './refusals.js';
import { createNew } from './vault-save.js';
import { LIBRARY_DOCUMENTS_QUERY, findByKey } from './vault-store.js';

/** How many times a repeated title is numbered before the owner is asked for another. */
const MAX_NUMBERED = 50;

/** A file and what is known of the document that holds it. */
const toLibraryFile = (item, doc) => ({
  ...toAttachmentView(item),
  documentId: doc.id,
  title: doc.title,
  category: doc.category,
  tags: doc.tags ?? [],
  fileRecord: doc.fileRecord === true,
});

/** Every file whose document is not in Trash, newest first, with its stored item. */
async function readLibrary(deps) {
  const [{ items, truncated }, documents] = await Promise.all([
    listAllAttachmentItems(deps),
    deps.store.queryDocs(CONTAINER, LIBRARY_DOCUMENTS_QUERY, [
      { name: '@docType', value: DOC_TYPES.document },
    ]),
  ]);
  const byId = new Map(documents.map((doc) => [doc.id, doc]));
  return {
    rows: items
      .filter((item) => byId.has(item.documentId))
      .map((item) => ({ item, doc: byId.get(item.documentId) })),
    truncated,
    documents,
  };
}

const newestFirst = (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));

/** The text documents among those read: not a file record, newest first, as list rows. */
const textDocuments = (documents) =>
  documents
    .filter((doc) => doc.fileRecord !== true)
    .map(toSummary)
    .sort(newestFirst);

/** The folder list without counts, each unfinished rename marked. */
const foldersListed = ({ own, notes }) => folderList(own, undefined, notes);

/** GET cms/doc-vault/files — no audit row: like the list, it returns no contents. */
async function listFiles(deps) {
  const { rows, truncated, documents } = await readLibrary(deps);
  return json(200, {
    ok: true,
    files: rows.map(({ item, doc }) => toLibraryFile(item, doc)),
    truncated,
    maxBytes: MAX_ATTACHMENT_BYTES,
    documents: textDocuments(documents),
    // Every folder a file can be filed in, built-in first (folders.js). A
    // server from before folders does not send this, and the page then
    // offers the built-in ones.
    folders: foldersListed(await readFolders(deps)),
  });
}

/** The title a file gets when none was given: its name without the extension. */
function titleFromName(name) {
  const base = name.slice(0, name.lastIndexOf('.')).replace(/[_\s]+/g, ' ').trim();
  return normalizeVaultTitle(base) ? base : 'File';
}

const numbered = (title, n) => {
  if (n === 1) return title;
  const suffix = ` (${n})`;
  return `${title.slice(0, MAX_TITLE_CHARS - suffix.length).trimEnd()}${suffix}`;
};

/** A new file record under the first free title: the one asked for, then "(2)", "(3)" and so on. */
async function createFileRecord(deps, { fields, adminId }) {
  for (let n = 1; n <= MAX_NUMBERED; n += 1) {
    const next = { ...fields, title: numbered(fields.title, n) };
    const key = dedupeKeyOf(next.category, next.title);
    if (await findByKey(deps, key)) continue;
    const made = await createNew(deps, {
      key,
      fields: next,
      source: SOURCES.uploaded,
      adminId,
      fileRecord: true,
    });
    if (made.doc) return made.doc;
  }
  return null;
}

/**
 * Take back a file record whose file could not be stored, so no empty
 * document is left. Best-effort and under its etag: one changed since is
 * someone's work and stays.
 */
const dropRecord = (deps, doc) =>
  deps.store.deleteDocIfMatch(CONTAINER, doc.id, doc._etag, doc.id).catch(() => {});

/** The first of these rows whose bytes are still in storage, or null. */
async function firstWithBytes(deps, rows) {
  for (const row of rows) {
    if (await deps.blobs.headBlobForDelivery(ATTACHMENT_CONTAINER, row.item.blobPath)) return row;
  }
  return null;
}

/**
 * POST cms/doc-vault/files. 201 `created`, 200 `already_stored`; 400 a name,
 * title, category or tag that cannot be right; 409 the title is taken too many
 * times; 413 too large; 415 the contents are not the kind the name says.
 */
async function createFile(deps, { request, context, user }) {
  const file = await readUploadedFile(request);
  const { title, category, tags } = file.body;
  const fields = validateFields(
    {
      title: typeof title === 'string' && title.trim() ? title : titleFromName(file.name),
      category: category || DEFAULT_CATEGORY,
      tags: tags ?? [],
      body: '',
      relatedLink: null,
    },
    { allowEmptyBody: true, folders: await readOwnFolders(deps) }
  );
  const { rows } = await readLibrary(deps);
  const held = await firstWithBytes(
    deps,
    rows.filter(({ item }) => item.sha256 && item.sha256 === file.sha256)
  );
  if (held) {
    return json(200, {
      ok: true,
      outcome: 'already_stored',
      file: toLibraryFile(held.item, held.doc),
    });
  }
  const doc = await createFileRecord(deps, { fields, adminId: adminIdOf(user) });
  refuseIf(!doc && TITLE_TAKEN);
  let item;
  try {
    item = await storeFile(deps, { doc, file, user });
  } catch (error) {
    await dropRecord(deps, doc);
    throw error;
  }
  await refuseIfDocumentWent(deps, doc, item);
  await recordMutationAudit(deps.store, {
    action: 'doc_vault_created',
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: { documentId: doc.id, version: doc.version, category: auditCategory(doc.category), via: 'file' },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });
  await auditFile(deps, 'doc_vault_attachment_added', { user, context, doc, item });
  return json(201, {
    ok: true,
    outcome: 'created',
    file: toLibraryFile(item, doc),
    document: toSummary(doc),
  });
}

/** Handler name → what a failure says it was doing, the work (handlers.js registers them). */
export const FILE_ROUTES = Object.freeze({
  listFiles: ['list the stored files', listFiles],
  createFile: ['store the file', createFile],
});
