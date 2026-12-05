/**
 * doc-vault/attachment-file.js — the pure half of a Doc Vault attachment
 * (owner decision 2026-12-05: every letter and application a pull request or
 * an issue produces is kept here as a .docx or a .pdf). Nothing here does I/O
 * and nothing here logs: it decides what an uploaded file may be, what it is
 * called, where its bytes are kept and what the page is shown of it. The
 * routes are ./attachments.js.
 *
 * ONLY TWO KINDS, TOLD BY THEIR BYTES. A file is a PDF when its bytes start
 * with `%PDF-`, and a Word document when they are a ZIP archive (`PK\3\4`)
 * that holds `[Content_Types].xml` and a `word/` folder, the parts every
 * .docx has. The file name's extension must say the same kind; a file whose
 * name and bytes disagree is refused, so a renamed program or web page is
 * never stored as a document. The stored type is the kind's own, never the
 * type the browser declared.
 *
 * WHY 10 MB AND 10 FILES. A letter or an application with a few pages of
 * pictures is well under 10 MB as a PDF or .docx; the file travels in one JSON
 * request as base64 (a third larger), which keeps the request under 14 MB, the
 * same order as the 15 MB admin image upload (admin-uploads.js). Ten files is
 * room for a letter, its PDF and a few supporting papers per document; more
 * than that is a sign the files belong in documents of their own.
 */

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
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

export const ATTACHMENT_KINDS = Object.freeze({
  pdf: Object.freeze({ extension: 'pdf', contentType: 'application/pdf' }),
  docx: Object.freeze({
    extension: 'docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }),
});

/** An attachment id as it arrives in a URL. The ids this code makes are UUIDs. */
export const ATTACHMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The Cosmos id of an attachment's item. '~' is legal in a Cosmos id and in no document id. */
export const attachmentDocId = (documentId, attachmentId) => `${documentId}~a${attachmentId}`;

/** The blob an attachment's bytes are kept in. */
export const attachmentBlobPath = (documentId, attachmentId, kind) =>
  `${ATTACHMENT_PREFIX}${documentId}/${attachmentId}.${ATTACHMENT_KINDS[kind].extension}`;

const PDF_MAGIC = Buffer.from('%PDF-', 'latin1');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const DOCX_PARTS = [Buffer.from('[Content_Types].xml', 'latin1'), Buffer.from('word/', 'latin1')];
/** The part a macro-enabled Word file (.docm) carries; such a file renamed .docx is refused. */
const MACRO_PART = Buffer.from('word/vbaProject.bin', 'latin1');

/**
 * The kind a file's bytes are, or null. The names inside a ZIP are stored as
 * plain text in its headers, so a search of the bytes finds them.
 *
 * @param {Buffer} bytes
 * @returns {'pdf'|'docx'|null}
 */
export function sniffAttachmentKind(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8) return null;
  if (bytes.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) return 'pdf';
  if (
    bytes.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC) &&
    DOCX_PARTS.every((part) => bytes.includes(part)) &&
    !bytes.includes(MACRO_PART)
  ) {
    return 'docx';
  }
  return null;
}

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
 * @returns {{ name: string, kind: 'pdf'|'docx' } | { error: string }}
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
  if (hasBadCharacter(name))
    return { error: 'The file name holds a character that is not allowed.' };
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const kind = Object.keys(ATTACHMENT_KINDS).find(
    (key) => ATTACHMENT_KINDS[key].extension === extension
  );
  if (!kind) return { error: 'Only .docx and .pdf files can be attached.' };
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
  const ascii = String(name)
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\%;]/g, '_');
  const encoded = encodeURIComponent(String(name)).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** The stored item for a new attachment. */
export function buildAttachment({ documentId, attachmentId, name, kind, bytes, adminId, now }) {
  return {
    id: attachmentDocId(documentId, attachmentId),
    docType: 'attachment',
    documentId,
    attachmentId,
    name,
    kind,
    contentType: ATTACHMENT_KINDS[kind].contentType,
    bytes,
    blobPath: attachmentBlobPath(documentId, attachmentId, kind),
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
