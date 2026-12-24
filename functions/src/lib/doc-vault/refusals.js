/**
 * doc-vault/refusals.js — the answers the Doc Vault's routes give
 * (doc-vault/handlers.js): the private JSON answer, every refusal by name,
 * and the Refusal a handler throws to answer with one. Nothing here repeats
 * what a request sent: each sentence names a rule, never a title or text.
 */
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { KEPT_VERSIONS, MAX_BODY_BYTES } from './model.js';
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from './attachment-file.js';

// ── answers ────────────────────────────────────────────────────────────────

// Private, never stored by a browser cache or anything between: the body can be a letter.
export const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

export const refused = ({ status, code, error }, extra = {}) =>
  json(status, { ok: false, code, error, ...extra });

export const TOO_LARGE = {
  status: 413,
  code: 'TOO_LARGE',
  error: `That is too large to be a document (the text can be at most ${MAX_BODY_BYTES / 1024} KB). Nothing was saved.`,
};
export const NOT_FOUND = { status: 404, code: 'NOT_FOUND', error: 'No such document.' };
export const VERSION_NOT_FOUND = {
  status: 404,
  code: 'VERSION_NOT_FOUND',
  error: `No such version. Only the newest ${KEPT_VERSIONS} versions of a document are kept.`,
};
export const BAD_ID = { status: 400, code: 'BAD_ID', error: 'A document id is required.' };
export const BAD_VERSION = {
  status: 400,
  code: 'BAD_VERSION',
  error: 'version must be a whole number from 1.',
};
export const ETAG_REQUIRED = {
  status: 400,
  code: 'ETAG_REQUIRED',
  error:
    'etag is required: send the etag of the version you are looking at (reload the document).',
};
export const IN_TRASH = {
  status: 409,
  code: 'IN_TRASH',
  error: 'This document is in Trash. Put it back first, then change it.',
};
export const NOT_IN_TRASH = {
  status: 409,
  code: 'NOT_IN_TRASH',
  error: 'This document is not in Trash. Move it to Trash first.',
};
export const PURGING = {
  status: 409,
  code: 'PURGING',
  error:
    'This document is being deleted for good and cannot be put back or changed. Open Trash and choose Delete forever to finish it.',
};
export const ALREADY_CURRENT = {
  status: 409,
  code: 'ALREADY_CURRENT',
  error: 'That is already the newest version.',
};
export const DUPLICATE = {
  status: 409,
  code: 'DUPLICATE',
  error:
    'Another document in the vault, or in its Trash, already has that title in that category. Choose a different title or category.',
};
export const NOT_PROVISIONED = {
  status: 503,
  code: 'NOT_PROVISIONED',
  error:
    'The Doc Vault has no storage yet: the doc_vault container has not been created. See docs/runbooks/doc-vault.md.',
};
// ── attachments (attachments.js) ───────────────────────────────────────────

export const BAD_ATTACHMENT_ID = {
  status: 400,
  code: 'BAD_ATTACHMENT_ID',
  error: 'An attachment id is required.',
};
export const ATTACHMENT_NOT_FOUND = {
  status: 404,
  code: 'ATTACHMENT_NOT_FOUND',
  error: 'No such attached file on this document.',
};
export const ATTACHMENT_TOO_LARGE = {
  status: 413,
  code: 'TOO_LARGE',
  error: `That file is too large to attach (at most ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB). Nothing was saved.`,
};
export const TOO_MANY_ATTACHMENTS = {
  status: 409,
  code: 'TOO_MANY_ATTACHMENTS',
  error: `A document can hold at most ${MAX_ATTACHMENTS} attached files. Remove one first.`,
};
export const NOT_A_DOCUMENT_FILE = {
  status: 415,
  code: 'WRONG_TYPE',
  error:
    'The contents of that file do not match its name, or it holds macros, so it was not stored. Open it, save a fresh copy and try that one.',
};
/** A text file saved in an older encoding (a way of writing letters as bytes), or not text. */
export const NOT_PLAIN_TEXT = {
  status: 415,
  code: 'WRONG_TYPE',
  error:
    'That file is not plain UTF-8 text, so it was not stored. In Excel choose Save As, "CSV UTF-8"; in Notepad choose Save As and the encoding UTF-8. Then try that file.',
};
/** Fifty documents already carry the title (files.js numbers a repeat). */
export const TITLE_TAKEN = {
  status: 409,
  code: 'DUPLICATE',
  error: 'Too many files in the vault already have that title. Give this one a different title.',
};
export const EMPTY_FILE = {
  status: 400,
  code: 'EMPTY_FILE',
  error: 'The file is empty or could not be read.',
};

// ── reading a document for a form (scan.js) ────────────────────────────────

const BY_HAND = 'Nothing was filled in; the fields stay to be filled by hand.';
const unreadable = (why) => ({ status: 422, code: 'UNREADABLE', error: `${why} ${BY_HAND}` });

/** A kind of file the reader has no way into (a spreadsheet, a slide deck, some picture formats). */
export const SCAN_UNSUPPORTED_KIND = unreadable(
  'That kind of file cannot be read for a form yet. Text documents, Word (.docx), PDF with text in it, text files and .png or .jpg pictures can.'
);
export const SCAN_EMPTY = unreadable('The document has no text to read.');
/** A PDF made of page pictures (a scan) has no text layer to read. */
export const SCAN_PDF_NO_TEXT = unreadable(
  'This PDF has no text in it (a scanned PDF is a set of pictures), and a scanned PDF cannot be read yet.'
);
export const SCAN_DAMAGED = unreadable(
  'The file could not be opened: it may be damaged or protected by a password.'
);
export const SCAN_FILE_TOO_LARGE = unreadable('The file is too large to be read for a form.');
export const SCAN_FILE_MISSING = {
  status: 404,
  code: 'ATTACHMENT_NOT_FOUND',
  error: 'The file is no longer in the vault.',
};
/** A document with several files and no word on which one to read. */
export const SCAN_WHICH_FILE = {
  status: 400,
  code: 'INVALID',
  error: 'This document holds no single file to read. Send the attachmentId of the file to read.',
};
export const SCAN_BAD_TARGET = {
  status: 400,
  code: 'INVALID',
  error: 'target must be "evidence" or "application".',
};
export const SCAN_BAD_QUESTIONS = {
  status: 400,
  code: 'INVALID',
  error:
    'questions must be a list of 1 to 60 questions, each with an id (letters, digits, and . _ : - only, at most 128 characters, used once) and a label of at most 300 characters; help can be at most 600 characters.',
};
export const SCAN_REQUEST_TOO_LARGE = {
  status: 413,
  code: 'TOO_LARGE',
  error: 'The request is too large. Nothing was read.',
};
export const SCAN_SWITCHED_OFF = {
  status: 409,
  code: 'SCAN_SWITCHED_OFF',
  error:
    'Reading a document to fill a form is switched off. To use it, switch on “Document reader” on the AI Engine page (the AI Services tab), then try again. Nothing was sent to a model.',
};
export const SCAN_NOT_CONFIGURED = {
  status: 503,
  code: 'AI_NOT_CONFIGURED',
  error:
    'No model is available to read the document: this feature uses Microsoft Foundry only, and it is not set up or not switched on. Check the Microsoft Foundry card on the Integrations page and the AI Engine page. Nothing was filled in.',
};
export const SCAN_DAILY_CAP = {
  status: 429,
  code: 'DAILY_CAP',
  error:
    'The limit on documents read for a form in one day has been reached. It starts again at midnight UTC. Fill the fields by hand until then.',
};
export const SCAN_TIMED_OUT = {
  status: 504,
  code: 'TIMEOUT',
  error: `The model took too long to read the document. ${BY_HAND} You can try again.`,
};
export const SCAN_MODEL_FAILED = {
  status: 502,
  code: 'AI_FAILED',
  error: `The model could not be reached or did not answer. ${BY_HAND} You can try again.`,
};
export const SCAN_BAD_ANSWER = {
  status: 502,
  code: 'INVALID_ANSWER',
  error: `The model did not give an answer that could be checked. ${BY_HAND} You can try again.`,
};

export const CONFLICT_MESSAGE =
  'This document changed in another tab or on another device since you opened it. Nothing was saved; reload it to see the latest version.';

/** Thrown inside a handler to answer with a refusal; the route wrapper turns it into the response. */
export class Refusal extends Error {
  constructor(refusal, extra = {}) {
    super(refusal.code);
    this.response = refused(refusal, extra);
    this.refusalCode = refusal.code;
  }
}

export const refuseIf = (refusal, extra) => {
  if (refusal) throw new Refusal(refusal, extra);
};

/**
 * True when a guarded write found the document changed (HTTP 412) or gone
 * (HTTP 404) since it was read. The two end the same way in this folder:
 * `conflict` (vault-store.js) reads what is stored now and answers with it,
 * or says the document no longer exists. The 412 half is the shared test
 * (cosmos-precondition.js); the 404 half is this folder's own.
 */
export const isChangedOrGone = (error) => isPreconditionFailed(error) || error?.code === 404;
