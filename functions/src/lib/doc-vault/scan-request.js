/**
 * doc-vault/scan-request.js — what a request to the scan route (scan.js) may
 * hold, checked: the form it is for, the file it names, and the questions
 * of an application. Anything else is refused with a sentence.
 */
import { isRecord } from '../ambassador/fields.js';
import { ATTACHMENT_ID_PATTERN } from './attachment-file.js';
import { BAD_ATTACHMENT_ID, SCAN_BAD_QUESTIONS, SCAN_BAD_TARGET, refuseIf } from './refusals.js';

export const SCAN_TARGETS = Object.freeze(['evidence', 'application']);
export const MAX_SCAN_QUESTIONS = 60;
export const MAX_QUESTION_LABEL_CHARS = 300;
export const MAX_QUESTION_HELP_CHARS = 600;
export const QUESTION_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

const oneLine = (value) => String(value).replace(/\s+/g, ' ').trim();

/** One question as asked, or null when it cannot be right. */
function readQuestion(item) {
  if (!isRecord(item) || typeof item.id !== 'string' || typeof item.label !== 'string') return null;
  const label = oneLine(item.label);
  const help = item.help === undefined || item.help === null ? '' : item.help;
  if (typeof help !== 'string') return null;
  const sound =
    QUESTION_ID_PATTERN.test(item.id) &&
    label.length > 0 &&
    label.length <= MAX_QUESTION_LABEL_CHARS &&
    help.length <= MAX_QUESTION_HELP_CHARS;
  return sound ? { id: item.id, label, help: oneLine(help) } : null;
}

/** The questions of an application scan: 1 to 60, each sound, no id twice. */
function readQuestions(value) {
  const list = Array.isArray(value) ? value : [];
  refuseIf((list.length === 0 || list.length > MAX_SCAN_QUESTIONS) && SCAN_BAD_QUESTIONS);
  const questions = list.map(readQuestion);
  const ids = new Set(questions.map((question) => question?.id));
  refuseIf((questions.includes(null) || ids.size !== questions.length) && SCAN_BAD_QUESTIONS);
  return questions;
}

/** What was asked: `{ target, attachmentId, questions }`, or the refusal. */
export function readScanRequest(body) {
  const sent = isRecord(body) ? body : {};
  refuseIf(!SCAN_TARGETS.includes(sent.target) && SCAN_BAD_TARGET);
  const hasFile = sent.attachmentId !== undefined && sent.attachmentId !== null;
  const badFile = hasFile && !(typeof sent.attachmentId === 'string' && ATTACHMENT_ID_PATTERN.test(sent.attachmentId));
  refuseIf(badFile && BAD_ATTACHMENT_ID);
  return {
    target: sent.target,
    attachmentId: hasFile ? sent.attachmentId : null,
    questions: sent.target === 'application' ? readQuestions(sent.questions) : [],
  };
}
