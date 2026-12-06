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

/** The first bytes of each kind: a PDF starts %PDF-, a .docx is a zip (PK, 03, 04). */
const SIGNATURES = [
  { kind: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { kind: 'docx', bytes: [0x50, 0x4b, 0x03, 0x04] },
];

const startsWith = (bytes, signature) =>
  bytes.length >= signature.length && signature.every((byte, at) => bytes[at] === byte);

/** 'pdf' or 'docx' from a file's first bytes, or null: a PDF starts %PDF-, a .docx is a zip (PK). */
export function kindFromBytes(bytes) {
  const b = bytes ?? new Uint8Array();
  return SIGNATURES.find((signature) => startsWith(b, signature.bytes))?.kind ?? null;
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
 * The checks made before a file's bytes are read, in order; the first that
 * fails gives the sentence. `kind` is read from the file's name.
 */
const ROOM_CHECKS = [
  {
    fails: ({ kind }) => !kind,
    says: () => 'Only Word (.docx) and PDF (.pdf) files can be attached.',
  },
  {
    fails: ({ count, limit }) => count >= limit,
    says: ({ limit }) => `A document can hold at most ${limit} files. Remove one first.`,
  },
  { fails: ({ file }) => file.size === 0, says: () => 'That file is empty.' },
  {
    fails: ({ file, maxBytes }) => file.size > maxBytes,
    says: ({ file, maxBytes }) =>
      `That file is ${formatFileSize(file.size)}; a file can be at most ${formatFileSize(maxBytes)}.`,
  },
];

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
  const context = { file, kind: kindFromName(file?.name), count, limit, maxBytes };
  const failed = ROOM_CHECKS.find((check) => check.fails(context));
  if (failed) return failed.says(context);
  const { kind } = context;
  const head = new Uint8Array(await read(file.slice(0, 8)));
  return kindFromBytes(head) === kind
    ? null
    : `That file is named .${kind} but is not a ${KIND_LABELS[kind]} file inside. Save it again as .${kind} and try again.`;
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
