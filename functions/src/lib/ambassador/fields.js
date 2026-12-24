/**
 * Field primitives shared by the ambassador validators (ADR 0033 §4): how a
 * string, a list, a link, a file reference or a period is read off a body.
 * Pure, tolerant of the wrong shape (a non-array list is an empty list), and
 * never throwing: refusal is the validator's job.
 */
import { isHttpUrl, toCalendarDate } from './model.js';
import { isValidBlobPath } from '../blob-paths.js';

export const str = (value, max = 4000) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';
export const optionalStr = (value, max) =>
  value === null || value === undefined ? null : str(value, max) || null;
export const stringList = (value, max = 50) =>
  Array.isArray(value)
    ? value
        .map((v) => str(v, 300))
        .filter(Boolean)
        .slice(0, max)
    : [];
export const wholeNumber = (value) => Math.max(0, Math.floor(Number(value) || 0));
export const isRecord = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const isBlank = (value) => value === null || value === undefined || value === '';

/**
 * An address a stored file or a badge may open at: a web address (http or
 * https) or a path on this site (`/api/public/media/...`, what an upload to
 * a public container answers). A path that starts with two slashes, or a
 * slash and a backslash, is refused: a browser reads it as another site.
 */
export function isLinkOrSitePath(value) {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (isHttpUrl(url)) return true;
  return url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\');
}

export function cleanLinks(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string')
        return isHttpUrl(item) ? { label: item, url: item.trim() } : null;
      if (!item || typeof item !== 'object') return null;
      const url = str(item.url, 2000);
      if (!isHttpUrl(url)) return null;
      return { label: str(item.label, 200) || url, url };
    })
    .filter(Boolean)
    .slice(0, 50);
}

/** The ids that name a document or a file in the Doc Vault, in the shapes its own routes accept. */
const VAULT_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A reference to something kept in the Doc Vault, or null. Two shapes:
 * `{ documentId, attachmentId }` names a stored file, and `{ documentId }`
 * alone names a text document (a pasted or uploaded letter, which has no
 * file). Only a missing `attachmentId` (the key absent, or null) means a text
 * document. One that is sent but is not a valid id, an empty string included,
 * makes the whole reference invalid; it is never quietly turned into a
 * document reference, so a browser that lost a file's id cannot store a
 * pointer to the wrong thing.
 * Only the shape is checked: the vault's own routes decide who may read the
 * file or the document, and answer 404 for one that is gone.
 */
function cleanVaultRef(value) {
  if (!isRecord(value)) return null;
  const documentId = str(value.documentId, 200);
  if (!VAULT_ID.test(documentId)) return null;
  if (value.attachmentId === undefined || value.attachmentId === null) return { documentId };
  const attachmentId = str(value.attachmentId, 200);
  return VAULT_ID.test(attachmentId) ? { documentId, attachmentId } : null;
}

/**
 * A stored file is one of three things: a reference to a file or a text
 * document in the Doc Vault (`vault`, since 2026-12-23), a URL (a public container's delivery URL,
 * or a link), or a PRIVATE reference `{ container, path }` that only the
 * editor-guarded download route serves (ambassador/files.js). An entry with
 * none of them is nothing to keep. Until 2026-10-05 only the URL form existed,
 * and a private upload — which answers no URL — was dropped here.
 *
 * The URL is held to isLinkOrSitePath, as a badge's is (#2061). One that
 * fails is left out, not refused: the page saves the whole list with every
 * upload, so a refusal would block each new upload behind an old entry. An
 * entry left with none of the three is left out with it.
 */
export function cleanFiles(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const rawUrl = str(item.url, 2000);
      const url = isLinkOrSitePath(rawUrl) ? rawUrl : '';
      const rawPath = str(item.path, 300);
      const path = rawPath && isValidBlobPath(rawPath) ? rawPath : '';
      const vault = cleanVaultRef(item.vault);
      if (!url && !path && !vault) return null;
      const documentType = str(item.documentType, 40);
      return {
        name: str(item.name, 300) || (path || url).split('/').pop() || 'File',
        url: url || null,
        container: path ? str(item.container, 80) || 'speakerevents' : null,
        path: path || null,
        bytes: Number.isFinite(Number(item.bytes)) ? Number(item.bytes) : null,
        uploadedAt: item.uploadedAt ? String(item.uploadedAt) : null,
        ...(vault ? { vault } : {}),
        // What the paper is (agreement, certificate ...): the page groups by it.
        ...(documentType ? { documentType } : {}),
      };
    })
    .filter(Boolean)
    .slice(0, 100);
}

export function cleanPeriod(value) {
  if (!value || typeof value !== 'object') return null;
  const start = toCalendarDate(value.start);
  const end = toCalendarDate(value.end);
  if (!start && !end) return null;
  return { start, end };
}
