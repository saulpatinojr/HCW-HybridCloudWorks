/**
 * doc-vault/attachment-file.js — the pure half of a Doc Vault attachment
 * (owner decision 2026-12-05: every letter and application a pull request or
 * an issue produces is kept here as a .docx or a .pdf). Nothing here does I/O
 * and nothing here logs: it decides what an uploaded file may be, what it is
 * called, where its bytes are kept and what the page is shown of it. The
 * routes are ./attachments.js.
 *
 * A CLOSED LIST OF KINDS, TOLD BY THEIR BYTES. The vault keeps the papers and
 * proof the owner gathers: PDFs, Office files, pictures and plain text
 * (ATTACHMENT_KINDS). Each kind has a check of the file's own bytes
 * (file-kinds.js), and the file name's extension must say the same kind; a
 * file whose name and bytes disagree is refused, so a renamed program or web
 * page is never stored as a document. Office files with macros, SVG and HTML
 * are not on the list, because each can carry a script. The stored type is the
 * kind's own, never the type the browser declared.
 *
 * WHY 20 MB AND 10 FILES. A scanned agreement or a phone photograph can pass
 * 10 MB. The file travels in one JSON request as base64 (a third larger), so
 * 20 MB keeps the request under 27 MB. Ten files is room for a letter, its PDF
 * and a few supporting papers per document; more than that is a sign the files
 * belong in documents of their own.
 */

import { resolveBlobPath } from '../blob-paths.js';
import { ATTACHMENT_KINDS, KIND_LIST, kindOfExtension, sniffKind } from './file-kinds.js';

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
/** Four base64 characters for every three bytes, rounded up: checked before the text is decoded. */
export const MAX_ATTACHMENT_BASE64_CHARS = Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4;
/** The whole upload request: the base64 text, the file name and the JSON around them. */
export const MAX_ATTACHMENT_REQUEST_BYTES = MAX_ATTACHMENT_BASE64_CHARS + 8 * 1024;
export const MAX_ATTACHMENT_NAME_CHARS = 200;

/**
 * Where the bytes live: the private `content` container, which the anonymous
 * media route does not serve (blob-paths.js PUBLIC_MEDIA_CONTAINERS), under a
 * prefix of the vault's own. blob-paths.js reserves the prefix, so the
 * editor's upload route and the gallery cannot write, read or delete there.
 */
export const ATTACHMENT_CONTAINER = 'content';
export const ATTACHMENT_PREFIX = 'doc-vault/';

export { ATTACHMENT_KINDS };

/** An attachment id as it arrives in a URL. */
export const ATTACHMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * WHY A FILE HAS A SLOT. A document's files fill numbered slots, 0 to 9, and
 * a file's item is stored under its slot's id, created only if that id is
 * free. Two uploads that pick the same slot cannot both be written: the
 * database refuses the second create (409), whichever server instance sends
 * it, so the limit holds without trusting a list that another instance may
 * not have seen yet. The attachment id the page uses is `<slot>_<file id>`,
 * so a read finds the item from the id alone and still checks the whole id.
 */
const SLOTTED_ID = /^(\d)_([A-Za-z0-9-]{1,60})$/;

/** The slot an attachment id names, or -1. */
export const attachmentSlot = (attachmentId) => {
  const match = SLOTTED_ID.exec(String(attachmentId));
  return match ? Number(match[1]) : -1;
};

/** The attachment id for a file in a slot. */
export const slottedAttachmentId = (slot, fileId) => `${slot}_${fileId}`;

/** The Cosmos id of a slot's item, or null for an id no slot can hold. '~' is in no document id. */
export function attachmentDocId(documentId, attachmentId) {
  const slot = attachmentSlot(attachmentId);
  return slot >= 0 && slot < MAX_ATTACHMENTS ? `${documentId}~s${slot}` : null;
}

/**
 * True when a stored path names a file in the vault's own folder, compared as
 * storage resolves it: a path that only starts with `doc-vault/` but climbs
 * out (`doc-vault/../other/x.pdf`) or is spelled another way (`\`, `.`,
 * `//`) is not one. Every read and delete of an attachment's blob asks this.
 */
export const isVaultBlobPath = (path) =>
  typeof path === 'string' &&
  path.length > ATTACHMENT_PREFIX.length &&
  path.startsWith(ATTACHMENT_PREFIX) &&
  resolveBlobPath(path) === path;

/** The blob a file's bytes are kept in: named by the file id, so a retry in another slot keeps it. */
export const attachmentBlobPath = (documentId, fileId, kind) =>
  `${ATTACHMENT_PREFIX}${documentId}/${fileId}.${ATTACHMENT_KINDS[kind].extension}`;

/**
 * True when a file's bytes are the kind its name said. Asked with the kind,
 * because plain text has no mark of its own to be recognised by.
 *
 * @param {Buffer} bytes
 * @param {string} kind a key of ATTACHMENT_KINDS
 */
export const bytesAreKind = (bytes, kind) => sniffKind(bytes, kind) === kind;

/**
 * True when the text holds a control character (C0 or C1), a Unicode format
 * character (a bidi override can make `invoice\u202efdp.docx` read as a PDF),
 * or a character that is not allowed in a file name.
 */
const hasBadCharacter = (text) => /[\p{Cc}\p{Cf}<>:"|?*]/u.test(text);

/**
 * The file name the owner gave, cleaned, with the kind its extension names:
 * `{ name, kind }`, or `{ error }` with a sentence that names the rule and
 * never repeats the name. A folder in front of the name is dropped.
 *
 * @param {unknown} filename
 * @returns {{ name: string, kind: string } | { error: string }}
 */
export function readAttachmentName(filename) {
  const raw = typeof filename === 'string' ? filename : '';
  const name = raw.split(/[\\/]/).pop().trim();
  if (!name) return { error: 'A file name is required.' };
  if (name.length > MAX_ATTACHMENT_NAME_CHARS) {
    return {
      error: `A file name can be at most ${MAX_ATTACHMENT_NAME_CHARS} characters.`,
    };
  }
  // A lone surrogate (half of an emoji's UTF-16 pair) cannot be encoded for
  // the download's header, so it is refused here rather than stored.
  if (!name.isWellFormed() || hasBadCharacter(name))
    return { error: 'The file name holds a character that is not allowed.' };
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const kind = kindOfExtension(extension);
  if (!kind) return { error: `That kind of file cannot be stored. The vault keeps ${KIND_LIST}.` };
  return { name, kind };
}

/**
 * The name for a download's Content-Disposition: a plain ASCII fallback in
 * `filename`, and the name as written, percent-encoded, in `filename*`
 * (RFC 6266), so an accented name survives and a quote cannot end the header.
 *
 * @param {string} name
 * @returns {string}
 */
export function contentDisposition(name) {
  // toWellFormed: a name stored before ill-formed names were refused still downloads.
  const text = String(name).toWellFormed();
  const ascii = text
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\%;]/g, '_');
  const encoded = encodeURIComponent(text).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** The stored item for a new attachment. */
export function buildAttachment({ documentId, slot, fileId, name, kind, bytes, sha256 = null, adminId, now }) {
  const attachmentId = slottedAttachmentId(slot, fileId);
  return {
    id: attachmentDocId(documentId, attachmentId),
    docType: 'attachment',
    documentId,
    attachmentId,
    name,
    kind,
    contentType: ATTACHMENT_KINDS[kind].contentType,
    bytes,
    // The fingerprint of the bytes: the same file sent twice is found by it (files.js).
    sha256,
    blobPath: attachmentBlobPath(documentId, fileId, kind),
    addedAt: now.toISOString(),
    addedBy: adminId,
  };
}

/** What the page is shown of an attachment: never where its bytes are kept. */
export function toAttachmentView(item) {
  return {
    id: item.attachmentId,
    name: item.name,
    kind: item.kind,
    contentType: item.contentType ?? ATTACHMENT_KINDS[item.kind]?.contentType ?? null,
    bytes: item.bytes ?? 0,
    addedAt: item.addedAt ?? null,
  };
}
