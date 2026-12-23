/**
 * One application per program (owner instruction 2026-12-23). The server now
 * refuses a second one; this is for the programs that already have two or
 * more. It works out what the kept application must hold so that nothing in
 * the others is lost when they are deleted.
 *
 * Lists are joined. A date or an answer the kept one lacks is filled in. What
 * cannot be joined is written into the kept one's notes in words: a different
 * answer to the same question, a different badge or period, the others' notes,
 * and their status history (the history itself belongs to the server and cannot be
 * written from a page).
 *
 * Pure: DuplicateApplications.jsx does the saving.
 */
import { ambassadorStatusInfo } from './ambassadorModel';
import { fileKey, FILES_MAX } from './applicationFiles';
import { ATTACHED_MAX } from './attachRecords';

/** The most the server keeps of each (functions/src/lib/ambassador/validate.js, fields.js). */
export const MERGE_LIMITS = Object.freeze({
  evidenceIds: ATTACHED_MAX,
  files: FILES_MAX,
  images: FILES_MAX,
  links: 50,
  responses: 300,
  notes: 20000,
  reviewerFeedback: 20000,
});

const LIST_WORDS = {
  evidenceIds: 'evidence items',
  files: 'files',
  images: 'pictures',
  links: 'links',
  responses: 'answers',
};
const TEXT_WORDS = { notes: 'notes', reviewerFeedback: 'reviewer feedback' };

const DATES = [
  'applicationDate',
  'submissionDeadline',
  'decisionDate',
  'startDate',
  'expirationDate',
  'renewalDate',
];

/** The programs with more than one application, each with its applications, newest first. */
export function duplicatePrograms(applications, programs) {
  return programs
    .map((program) => ({
      program,
      applications: applications
        .filter((a) => a.programId === program.id)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))),
    }))
    .filter((group) => group.applications.length > 1);
}

/** Every item of the lists once, by `keyOf`; the first to carry a key is kept. */
function union(lists, keyOf) {
  const seen = new Map();
  for (const item of lists.flat()) {
    const key = keyOf(item);
    if (key && !seen.has(key)) seen.set(key, item);
  }
  return [...seen.values()];
}

const all = (applications, field) => applications.map((a) => a[field] || []);

/** The answers: the kept one's, each blank filled from the others, and what differs, in words. */
function mergeResponses(keep, others) {
  const merged = new Map((keep.responses || []).map((r) => [r.questionId, r.text || '']));
  const differing = [];
  for (const { questionId, text } of all(others, 'responses').flat()) {
    if (!text?.trim()) continue;
    const held = merged.get(questionId);
    if (!held?.trim()) merged.set(questionId, text);
    else if (held.trim() !== text.trim())
      differing.push(`Other answer to "${questionId}": ${text}`);
  }
  return {
    responses: [...merged].map(([questionId, text]) => ({ questionId, text })),
    differing,
  };
}

/** What the kept one's notes say of an application that is going. */
function epitaph(application) {
  const status = (id) => ambassadorStatusInfo(id).label;
  const lines = [
    `Merged from another application, "${application.title || 'untitled'}": status ${status(application.status)}, started ${application.createdAt?.slice(0, 10) || 'on an unknown date'}.`,
  ];
  const dates = DATES.filter((key) => application[key]).map(
    (key) => `${key.replace(/([A-Z])/g, ' $1').toLowerCase()} ${application[key]}`
  );
  if (dates.length > 0) lines.push(`Its dates: ${dates.join(', ')}.`);
  for (const row of application.history || []) {
    lines.push(
      `${row.at?.slice(0, 10) || ''} ${row.from ? `${status(row.from)} to ` : ''}${status(row.to)}${row.note ? `: ${row.note}` : ''}`.trim()
    );
  }
  const { start, end } = application.qualificationPeriod || {};
  if (start || end) lines.push(`Its qualification period: ${start || '?'} to ${end || '?'}.`);
  if (application.badgeImageUrl) lines.push(`Its badge image: ${application.badgeImageUrl}`);
  if (application.notes?.trim()) lines.push(`Its notes: ${application.notes.trim()}`);
  return lines.join('\n');
}

const joined = (parts) =>
  parts
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join('\n\n');

/**
 * What to save on `keep` so it holds everything the `others` do.
 * @returns {{ body: object, problem: string|null }} `problem` when it would
 *   not fit, and nothing should be saved or deleted
 */
export function mergeApplications(keep, others) {
  const everyone = [keep, ...others];
  const { responses, differing } = mergeResponses(keep, others);
  const body = {
    evidenceIds: union(all(everyone, 'evidenceIds'), (id) => id),
    files: union(all(everyone, 'files'), fileKey),
    images: union(all(everyone, 'images'), fileKey),
    links: union(all(everyone, 'links'), (link) => link.url),
    responses,
    // Left out when it is there already: a merge whose deletes were refused is run again.
    notes: joined([
      keep.notes,
      ...[...others.map(epitaph), ...differing].filter((part) => !keep.notes?.includes(part)),
    ]),
    reviewerFeedback: joined([
      keep.reviewerFeedback,
      ...others
        .map((a) => a.reviewerFeedback)
        .filter((text) => text && !keep.reviewerFeedback?.includes(text.trim())),
    ]),
  };
  for (const key of [...DATES, 'badgeImageUrl', 'qualificationPeriod']) {
    const filled = !keep[key] && others.find((a) => a[key])?.[key];
    if (filled) body[key] = filled;
  }
  // The kept one's value wins, unless it is blank.
  const customValues = {};
  for (const [key, value] of everyone.flatMap((a) => Object.entries(a.customValues || {}))) {
    if (!customValues[key]) customValues[key] = value;
  }
  if (Object.keys(customValues).length > 0) body.customValues = customValues;
  if (everyone.some((a) => a.private !== false)) body.private = true;
  const tooMany = Object.keys(LIST_WORDS).find((key) => body[key].length > MERGE_LIMITS[key]);
  const tooLong = Object.keys(TEXT_WORDS).find((key) => body[key].length > MERGE_LIMITS[key]);
  let problem = null;
  if (tooMany) {
    problem = `Together they hold ${body[tooMany].length} ${LIST_WORDS[tooMany]}, and one application keeps ${MERGE_LIMITS[tooMany]}. Open them and remove some first.`;
  } else if (tooLong) {
    problem = `Together their ${TEXT_WORDS[tooLong]} are too long for one application. Open them and shorten them first.`;
  }
  return { body, problem };
}
