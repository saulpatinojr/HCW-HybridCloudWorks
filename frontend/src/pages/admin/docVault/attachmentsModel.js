/**
 * Attached files on a Doc Vault document: the routes, the limits and the
 * checks the browser makes before it sends a file. The server half, and the
 * rules these mirror, is functions/src/lib/doc-vault/attachment-file.js; the
 * API is the rule, and this only spares an upload the API would refuse.
 */
import { docRoute } from './docVaultModel';

export const attachmentsRoute = (id) => `${docRoute(id)}/attachments`;
export const attachmentRoute = (id, attachmentId) =>
  `${attachmentsRoute(id)}/${encodeURIComponent(attachmentId)}`;

/** The most one file may be, and the most files one document may hold (the API's own numbers). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;

/** What the file picker offers. */
export const ATTACHMENT_ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const KIND_LABELS = { pdf: 'PDF', docx: 'Word' };

/** 'pdf' or 'docx' from a file's name, or null. */
export function kindFromName(name) {
  const match = /\.(pdf|docx)$/i.exec(String(name ?? ''));
  return match ? match[1].toLowerCase() : null;
}

/** 'pdf' or 'docx' from a file's first bytes, or null: a PDF starts %PDF-, a .docx is a zip (PK). */
export function kindFromBytes(bytes) {
  const b = bytes ?? new Uint8Array();
  if (b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-') return 'pdf';
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return 'docx';
  }
  return null;
}

/** `532 bytes`, `12.3 KB`, `4.2 MB`. */
export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 100 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const read = (blob) =>
  typeof blob.arrayBuffer === 'function'
    ? blob.arrayBuffer()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      });

/**
 * Why this file cannot be attached, as a sentence, or null when it can.
 * Checks the name, the size, the count and the first bytes.
 * @param {File} file
 * @param {{ count: number, limit?: number, maxBytes?: number }} room
 */
export async function attachmentProblem(
  file,
  { count, limit = MAX_ATTACHMENTS, maxBytes = MAX_ATTACHMENT_BYTES }
) {
  const kind = kindFromName(file?.name);
  if (!kind) return 'Only Word (.docx) and PDF (.pdf) files can be attached.';
  if (count >= limit) return `A document can hold at most ${limit} files. Remove one first.`;
  if (file.size === 0) return 'That file is empty.';
  if (file.size > maxBytes) {
    return `That file is ${formatFileSize(file.size)}; a file can be at most ${formatFileSize(maxBytes)}.`;
  }
  const head = new Uint8Array(await read(file.slice(0, 8)));
  if (kindFromBytes(head) !== kind) {
    return `That file is named .${kind} but is not a ${KIND_LABELS[kind]} file inside. Save it again as .${kind} and try again.`;
  }
  return null;
}

/** A file's bytes as base64, read in pieces so a large file does not overflow the call stack. */
export async function fileToBase64(file) {
  const bytes = new Uint8Array(await read(file));
  let binary = '';
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP) {
    binary += String.fromCharCode(...bytes.subarray(i, i + STEP));
  }
  return btoa(binary);
}
