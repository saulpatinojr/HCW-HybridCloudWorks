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

/** Every stored file, and where a file is stored as a document of its own (doc-vault/files.js). */
export const VAULT_FILES_ROUTE = 'cms/doc-vault/files';

/** The most one file may be, and the most files one document may hold (the API's own numbers). */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
/** The longest file name the API takes, in UTF-16 units as it counts them. */
export const MAX_ATTACHMENT_NAME_CHARS = 200;

const OPEN_XML = 'application/vnd.openxmlformats-officedocument';
const kind = (label, extensions, contentType, show = null) =>
  Object.freeze({ label, extensions: Object.freeze(extensions), contentType, show });

/**
 * The kinds of file the vault keeps, the server's list
 * (functions/src/lib/doc-vault/file-kinds.js; attachmentsModel.test.js fails
 * when the two differ). `show` says how the page can draw one: a picture, a
 * PDF, or text. A kind without it is downloaded and opened in its own program
 * (no browser but Safari draws a HEIC picture).
 */
export const FILE_KINDS = Object.freeze({
  pdf: kind('PDF', ['pdf'], 'application/pdf', 'pdf'),
  docx: kind('Word', ['docx'], `${OPEN_XML}.wordprocessingml.document`),
  xlsx: kind('Excel', ['xlsx'], `${OPEN_XML}.spreadsheetml.sheet`),
  pptx: kind('PowerPoint', ['pptx'], `${OPEN_XML}.presentationml.presentation`),
  png: kind('PNG picture', ['png'], 'image/png', 'image'),
  jpg: kind('JPEG picture', ['jpg', 'jpeg'], 'image/jpeg', 'image'),
  gif: kind('GIF picture', ['gif'], 'image/gif', 'image'),
  webp: kind('WebP picture', ['webp'], 'image/webp', 'image'),
  heic: kind('HEIC picture', ['heic', 'heif'], 'image/heic'),
  txt: kind('Text', ['txt'], 'text/plain; charset=utf-8', 'text'),
  md: kind('Markdown', ['md', 'markdown'], 'text/markdown; charset=utf-8', 'text'),
  csv: kind('CSV', ['csv'], 'text/csv; charset=utf-8', 'text'),
});

export const kindLabel = (key) => FILE_KINDS[key]?.label ?? String(key ?? '');

/** The kinds in words, for a hint or a refusal. */
export const KINDS_IN_WORDS =
  'PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), pictures (.png, .jpg, .gif, .webp, .heic) and text (.txt, .md, .csv)';

/** What the file picker offers. */
export const ATTACHMENT_ACCEPT = Object.values(FILE_KINDS)
  .flatMap(({ extensions }) => extensions.map((extension) => `.${extension}`))
  .join(',');

/** The kind a file's name says it is ('pdf', 'docx', 'jpg' ...), or null. */
export function kindFromName(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name ?? ''));
  const extension = match?.[1].toLowerCase();
  return (
    Object.keys(FILE_KINDS).find((key) => FILE_KINDS[key].extensions.includes(extension)) ?? null
  );
}

/** The marks at the start of each kind; the three Office kinds are zips and share one. */
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const MARKS = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],
  docx: ZIP,
  xlsx: ZIP,
  pptx: ZIP,
  png: [0x89, 0x50, 0x4e, 0x47],
  jpg: [0xff, 0xd8, 0xff],
  gif: [0x47, 0x49, 0x46, 0x38],
  webp: [0x52, 0x49, 0x46, 0x46],
};

/**
 * Do a file's first bytes fit the kind its name says? Text and HEIC have no
 * mark checked here and always fit; the API looks at the whole file.
 */
export function bytesFitKind(bytes, key) {
  const mark = MARKS[key];
  if (!mark) return true;
  return (bytes?.length ?? 0) >= mark.length && mark.every((byte, at) => bytes[at] === byte);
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
 * A control or Unicode format character (a bidi override can make
 * `invoice\u202efdp.docx` read as a PDF), or one a file name may not hold.
 */
const hasBadCharacter = (text) => /[\p{Cc}\p{Cf}<>:"|?*]/u.test(text);

/** The name as the API reads it: any folder in front dropped, spaces trimmed. */
const nameOf = (file) =>
  String(file?.name ?? '')
    .split(/[\\/]/)
    .pop()
    .trim();

/**
 * The checks made before a file's bytes are read, in order (the name's
 * mirror functions/src/lib/doc-vault/attachment-file.js readAttachmentName); the first that
 * fails gives the sentence. `kind` is read from the file's name.
 */
const ROOM_CHECKS = [
  {
    fails: ({ name }) => !name,
    says: () => 'A file name is required.',
  },
  {
    fails: ({ name }) => name.length > MAX_ATTACHMENT_NAME_CHARS,
    says: () => `A file name can be at most ${MAX_ATTACHMENT_NAME_CHARS} characters.`,
  },
  {
    // A lone surrogate (half of an emoji's pair) cannot go in the download's header.
    fails: ({ name }) => !name.isWellFormed() || hasBadCharacter(name),
    says: () => 'The file name holds a character that is not allowed.',
  },
  {
    // A name before the extension: a bare `.pdf` is refused, as the API does.
    fails: ({ name, kind: named }) => !named || name.lastIndexOf('.') <= 0,
    says: () => `The vault keeps ${KINDS_IN_WORDS}. This file is another kind.`,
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
 * @param {{ count?: number, limit?: number, maxBytes?: number }} [room]
 */
export async function attachmentProblem(
  file,
  { count = 0, limit = MAX_ATTACHMENTS, maxBytes = MAX_ATTACHMENT_BYTES } = {}
) {
  const name = nameOf(file);
  const context = { file, name, kind: kindFromName(name), count, limit, maxBytes };
  const failed = ROOM_CHECKS.find((check) => check.fails(context));
  if (failed) return failed.says(context);
  const { kind: named } = context;
  const head = new Uint8Array(await read(file.slice(0, 8)));
  if (bytesFitKind(head, named)) return null;
  const label = kindLabel(named);
  const article = label.startsWith('E') ? 'an' : 'a';
  return `That file's name says it is ${article} ${label} file, but it is not one inside. Save it again in that format and try again.`;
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
