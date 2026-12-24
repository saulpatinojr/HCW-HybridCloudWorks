/**
 * doc-vault/scan-answer.js — the model's answer to the scan route (scan.js),
 * checked before any of it reaches a form: known fields only, each through
 * the form's own cleaner, and answers only to the questions that were asked.
 */
import { validateApplication, validateEvidence } from '../ambassador/validate.js';
import { isRecord } from '../ambassador/fields.js';
import { Refusal, SCAN_BAD_ANSWER } from './refusals.js';

/** The fields an evidence scan may answer, in the order they are returned. */
export const EVIDENCE_SCAN_FIELDS = Object.freeze([
  'title',
  'description',
  'date',
  'url',
  'technology',
  'tags',
  'metrics',
]);
const METRIC_KEYS = Object.freeze(['reach', 'attendees', 'views', 'credits']);
const FULL_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The longest link the evidence form keeps (ambassador/validate.js). */
const MAX_LINK_CHARS = 2000;

/** One evidence field through the evidence form's own cleaner; undefined when it is refused. */
function cleanedEvidence(key, value) {
  const cleaned = validateEvidence({ [key]: value }, { partial: true });
  return cleaned.error ? undefined : cleaned.value[key];
}

const textOrNothing = (key) => (value) =>
  typeof value === 'string' ? cleanedEvidence(key, value) || undefined : undefined;

/** A link is kept whole or not at all: one too long for the form is dropped, never cut. */
const linkOrNothing = (value) =>
  typeof value === 'string' && value.trim().length <= MAX_LINK_CHARS ? cleanedEvidence('url', value) || undefined : undefined;

/** A list of strings, each once; undefined when nothing is left. */
const listOrNothing = (key) => (value) => {
  if (!Array.isArray(value)) return undefined;
  const list = cleanedEvidence(key, [...new Set(value.filter((item) => typeof item === 'string'))]);
  return list?.length ? list : undefined;
};

/** Only the counts that are numbers of zero or more; undefined when none is. */
function metricsOrNothing(value) {
  if (!isRecord(value)) return undefined;
  const stated = METRIC_KEYS.filter(
    (key) => typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0
  );
  const cleaned = cleanedEvidence('metrics', Object.fromEntries(stated.map((key) => [key, value[key]])));
  return stated.length && cleaned ? Object.fromEntries(stated.map((key) => [key, cleaned[key]])) : undefined;
}

const EVIDENCE_READERS = Object.freeze({
  title: textOrNothing('title'),
  description: textOrNothing('description'),
  // The whole value must be a date: "2026-03-14 or so" is not one.
  date: (value) => (typeof value === 'string' && FULL_DATE.test(value.trim()) ? cleanedEvidence('date', value) || undefined : undefined),
  url: linkOrNothing,
  technology: listOrNothing('technology'),
  tags: listOrNothing('tags'),
  metrics: metricsOrNothing,
});

/** The fields of an evidence answer that pass, and no others. Throws for an answer that is not an object. */
export function readEvidenceAnswer(answer) {
  if (!isRecord(answer)) throw new Refusal(SCAN_BAD_ANSWER);
  const fields = {};
  for (const key of EVIDENCE_SCAN_FIELDS) {
    const value = Object.hasOwn(answer, key) ? EVIDENCE_READERS[key](answer[key]) : undefined;
    if (value !== undefined) fields[key] = value;
  }
  return fields;
}

/** The question an answer row names ("Q3", "3" or 3), or null. */
function askedQuestion(row, questions) {
  const match = /^Q?(\d{1,3})$/i.exec(String(row.question ?? '').trim());
  return match ? questions[Number(match[1]) - 1] ?? null : null;
}

/** One answer through the application form's own response cleaner; '' when nothing is left. */
function cleanedAnswerText(questionId, text) {
  const cleaned = validateApplication({ responses: [{ questionId, text }] }, { partial: true });
  return cleaned.error ? '' : cleaned.value.responses[0]?.text ?? '';
}

/**
 * The answers to questions that were asked, one for each, in the order the
 * questions were asked. Throws for an answer that is not an object or whose
 * `answers` is not a list.
 */
export function readApplicationAnswer(answer, questions) {
  if (!isRecord(answer)) throw new Refusal(SCAN_BAD_ANSWER);
  const rows = answer.answers ?? [];
  if (!Array.isArray(rows)) throw new Refusal(SCAN_BAD_ANSWER);
  const byId = new Map();
  for (const row of rows) {
    const question = isRecord(row) && typeof row.text === 'string' ? askedQuestion(row, questions) : null;
    const text = question && !byId.has(question.id) ? cleanedAnswerText(question.id, row.text) : '';
    if (text) byId.set(question.id, text);
  }
  return questions
    .filter((question) => byId.has(question.id))
    .map((question) => ({ questionId: question.id, text: byId.get(question.id) }));
}
