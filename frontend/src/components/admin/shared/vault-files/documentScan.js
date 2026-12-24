/**
 * Reading one Doc Vault document for a form (2026-12-24): the server sends
 * the document to a model and answers which of the form's fields it can fill
 * (functions/src/lib/doc-vault/scan.js). Nothing is saved by a scan; the form
 * shows what came back and the owner saves it, or not.
 *
 *   POST cms/doc-vault/{documentId}/scan
 *     { attachmentId?, target: 'evidence' | 'application', questions? }
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before this route answers 404 or 405 with no
 * code of its own; `scanRouteMissing` is that, and the form then says the
 * reading arrives with the next deploy and stays usable by hand.
 */
import { postJSON } from '@/lib/api';

const scanRoute = (documentId) => `cms/doc-vault/${encodeURIComponent(documentId)}/scan`;

/** The limits the server holds a question to (scan.js); one past them is not sent. */
const QUESTION_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
export const MAX_SCAN_QUESTIONS = 60;
const MAX_LABEL_CHARS = 300;
const MAX_HELP_CHARS = 600;

const oneLine = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The questions a scan may be asked, in the shape the server takes: at most
 * sixty, each with an id it accepts and a label that is not empty.
 * @param {{ id: string, label: string, help?: string }[]} questions
 */
export function scanQuestions(questions) {
  return (questions ?? [])
    .map((question) => ({
      id: String(question.id ?? ''),
      label: oneLine(question.label).slice(0, MAX_LABEL_CHARS),
      help: oneLine(question.help).slice(0, MAX_HELP_CHARS),
    }))
    .filter((question) => QUESTION_ID.test(question.id) && question.label)
    .slice(0, MAX_SCAN_QUESTIONS);
}

/** Did a server that has no scan route answer? Its 404 carries no code; the route's own always do. */
export const scanRouteMissing = (error) =>
  (error?.status === 404 || error?.status === 405) && !error?.code;

export const SCAN_NOT_AVAILABLE_YET =
  'Reading a document arrives with the next server deploy. Fill the fields by hand for now.';
const NEEDS_PUBLISHER = 'Reading a document needs the publisher role.';
const FAILED = 'The document could not be read this time. Try again, or fill the fields by hand.';

/**
 * Why a scan did not answer, as `{ status, words }`. `later` is a server
 * without the route; every other failure is `failed`, in the server's own
 * sentence when it sent one with a code.
 */
export function scanFailure(error) {
  if (scanRouteMissing(error)) return { status: 'later', words: SCAN_NOT_AVAILABLE_YET };
  if (error?.status === 403) return { status: 'failed', words: NEEDS_PUBLISHER };
  return { status: 'failed', words: (error?.code && error?.message) || FAILED };
}

/**
 * Read one document. Resolves to the server's answer: `fields` for an
 * evidence item, `answers` for an application; either may be empty.
 * @param {{ documentId: string, attachmentId?: string }} ref
 * @param {{ target: 'evidence'|'application', questions?: object[] }} ask
 */
export function scanVaultDocument(ref, { target, questions }) {
  return postJSON(scanRoute(ref.documentId), {
    ...(ref.attachmentId ? { attachmentId: ref.attachmentId } : {}),
    target,
    ...(target === 'application' ? { questions } : {}),
  });
}
