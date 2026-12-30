/**
 * session-catalog/sheet.js — the pure half of a profile's sheet PDF (#2451;
 * design: docs/architecture/session-profiles.md, section 2). Nothing here
 * does I/O or logs: it decides what an uploaded sheet may be, what it is
 * called and where its bytes are kept. The routes are in ./handlers.js.
 *
 * PRIVATE. The bytes live in the private `content` container, which the
 * anonymous media route does not serve (blob-paths.js PUBLIC_MEDIA_CONTAINERS),
 * under `session-catalog/`, a folder blob-paths.js reserves so no shared
 * route (the editors' upload route, the Image Gallery) can write, read or
 * delete there. Only the catalog's own sheet routes, owner-only like the
 * rest of the catalog, name the blob.
 *
 * ONE WAY OF TELLING A PDF. The bytes are checked with the Doc Vault's own
 * byte check (doc-vault/file-kinds.js sniffKind), and the download's
 * Content-Disposition is built by the vault's helper, so there is one rule
 * for each across the site. Nothing else of the vault is used: a sheet is not
 * a vault document and no vault route can reach it.
 */
import { createHash } from 'node:crypto';
import { resolveBlobPath } from '../blob-paths.js';
import { contentDisposition } from '../doc-vault/attachment-file.js';
import { sniffKind } from '../doc-vault/file-kinds.js';
import { PROFILE_LIMITS } from './lists.js';

export const SHEET_CONTAINER = 'content';
export const SHEET_PREFIX = 'session-catalog/';
export const SHEET_CONTENT_TYPE = 'application/pdf';
export const MAX_SHEET_BYTES = PROFILE_LIMITS.sheetBytes;
/** Four base64 characters for every three bytes, rounded up: checked before the text is decoded. */
export const MAX_SHEET_BASE64_CHARS = Math.ceil(MAX_SHEET_BYTES / 3) * 4;
/** The whole upload request: the base64 text, the file name, the etag and the JSON around them. */
export const MAX_SHEET_REQUEST_BYTES = MAX_SHEET_BASE64_CHARS + 8 * 1024;
export const MAX_SHEET_NAME_CHARS = 200;

export { contentDisposition };

/** A control or format character, or one a file name may not hold. */
const hasBadCharacter = (text) => /[\p{Cc}\p{Cf}<>:"|?*]/u.test(text);

/**
 * The file name the owner gave, cleaned: `{ name }`, or `{ error }` with a
 * sentence that names the rule and never repeats the name. A folder in front
 * of the name is dropped. The name must end in .pdf.
 */
export function readSheetName(filename) {
  const raw = typeof filename === 'string' ? filename : '';
  const name = raw.split(/[\\/]/).pop().trim();
  if (!name) return { error: 'A file name is required.' };
  if (name.length > MAX_SHEET_NAME_CHARS) {
    return { error: `A file name can be at most ${MAX_SHEET_NAME_CHARS} characters.` };
  }
  if (!name.isWellFormed() || hasBadCharacter(name)) {
    return { error: 'The file name holds a character that is not allowed.' };
  }
  if (!/\.pdf$/i.test(name) || name.length < 5) return { error: 'A session sheet must be a PDF (.pdf).' };
  return { name };
}

/**
 * The uploaded bytes, checked: `{ bytes, sha256 }`, or `{ refusal }` naming
 * which rule failed (`TOO_LARGE`, `EMPTY`, `NOT_A_PDF`). The size is checked
 * before the text is decoded.
 */
export function readSheetBytes(contentBase64) {
  const data = typeof contentBase64 === 'string' ? contentBase64 : '';
  if (data.length > MAX_SHEET_BASE64_CHARS) return { refusal: 'TOO_LARGE' };
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length === 0) return { refusal: 'EMPTY' };
  if (bytes.length > MAX_SHEET_BYTES) return { refusal: 'TOO_LARGE' };
  if (sniffKind(bytes, 'pdf') !== 'pdf') return { refusal: 'NOT_A_PDF' };
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Where a new sheet's bytes go: a random name, so a replaced file never shares one with the file before it. */
export const sheetBlobPath = (catalogId, fileId) => `${SHEET_PREFIX}${catalogId}/${fileId}.pdf`;

/**
 * True when a stored path names a sheet of this entry, compared as storage
 * resolves it: a path that only starts right but climbs out, or is spelled
 * another way, is not one. Every read and delete of a sheet's blob asks this.
 */
export function isSheetBlobPath(path, catalogId) {
  if (typeof path !== 'string' || typeof catalogId !== 'string' || !catalogId) return false;
  const folder = `${SHEET_PREFIX}${catalogId}/`;
  const isInFolder = path.startsWith(folder) && path.length > folder.length;
  return isInFolder && resolveBlobPath(path) === path;
}

/** The stored details of a sheet. `blobPath` stays on the server (profile.js toSheetView). */
export const buildSheetFile = ({ name, bytes, sha256, blobPath, nowIso }) => ({
  name,
  bytes,
  sha256,
  blobPath,
  addedAt: nowIso,
});
