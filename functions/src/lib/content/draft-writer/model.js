/**
 * model.js — the draft writer's record, kept on the draft as `draftWriter`.
 *
 * What the owner asked for (a web link, four answers, the notes they picked),
 * the suggestion that came back, the text it replaced, and the pages that may
 * be named as references. It has two writers, the Drafts page's writer route
 * (cms/drafts-writer.js) and the `write-draft` job (job.js); every save and
 * create refuses the field, public answers and agent keys never carry it, and
 * it is removed when the draft goes to review.
 *
 * The job's own record holds the draft's id and nothing else, because job
 * records are kept and listed. The words stay here.
 */
import { AuthoredError } from '../../http/error-response.js';
import { ID } from '../../brain/model.js';
import { isLiveRun } from '../deep-review/model.js';

export const WRITE_DRAFT_JOB_TYPE = 'write-draft';

/** write: a new article from a web link. improve: a better version. references: pages to name. */
export const WRITER_MODES = Object.freeze(['write', 'improve', 'references']);

/** The four optional questions, in the order the page asks them. */
export const STORY_QUESTIONS = Object.freeze([
  ['happened', 'What happened when you tried it?'],
  ['surprised', 'What surprised you?'],
  ['opinion', 'What is your opinion?'],
  ['advice', 'What would you tell a student?'],
]);

export const MAX_ANSWER_CHARS = 2000;
export const MAX_NOTES = 5;
export const MAX_LINKS = 10;
export const MAX_URL_CHARS = 2000;

export class WriterInputError extends AuthoredError {}
const fail = (message) => {
  throw new WriterInputError(message);
};

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function cleanAnswers(value) {
  if (value === undefined || value === null) return {};
  if (!isObject(value)) fail('answers must be an object.');
  const out = {};
  for (const [key, label] of STORY_QUESTIONS) {
    const answer = value[key];
    if (answer === undefined || answer === null || answer === '') continue;
    if (typeof answer !== 'string') fail(`The answer to "${label}" must be text.`);
    if (answer.length > MAX_ANSWER_CHARS) fail(`The answer to "${label}" is too long (at most ${MAX_ANSWER_CHARS} characters).`);
    if (answer.trim()) out[key] = answer.trim();
  }
  return out;
}

function cleanNoteIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string' || !ID.test(id))) fail('noteIds must be a list of note ids.');
  const ids = [...new Set(value)];
  if (ids.length > MAX_NOTES) fail(`Pick at most ${MAX_NOTES} notes.`);
  return ids;
}

/** A web address without a sign-in in it. Whether it may be fetched is the fetch's own check. */
function isWebLink(url) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function cleanLink(value) {
  const url = typeof value === 'string' ? value.trim() : '';
  if (!isWebLink(url) || url.length > MAX_URL_CHARS) fail('That is not a web link. It should start with https://.');
  return url;
}

function cleanLinks(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail('links must be a list of web links.');
  if (value.length > MAX_LINKS) fail(`Paste at most ${MAX_LINKS} links at a time.`);
  return [...new Set(value.map(cleanLink))];
}

/** A request as it is stored. Throws WriterInputError with a sentence for the owner. */
export function cleanWriterRequest(input) {
  if (!isObject(input)) fail('A request is required.');
  const { mode } = input;
  if (!WRITER_MODES.includes(mode)) fail(`mode must be one of ${WRITER_MODES.join(', ')}.`);
  if (mode === 'references') return { mode, links: cleanLinks(input.links) };
  return {
    mode,
    url: mode === 'write' ? cleanLink(input.url) : null,
    answers: cleanAnswers(input.answers),
    noteIds: cleanNoteIds(input.noteIds),
    // The page made up a title so the draft could be saved; the writer's own replaces it
    // (drafts-writer.js stores which title that was).
    ...(mode === 'write' && { replaceTitle: input.replaceTitle === true }),
  };
}

/** True while a started run may still finish. */
export const isWriterBusy = (record, nowMs) => record?.status === 'running' && isLiveRun(record, nowMs);

/**
 * Whether this person asked for what the record holds. Their answers, their
 * notes and a version written from them are shown to nobody else, whatever
 * role the other person has.
 */
export const isAsker = (record, user) => Boolean(record?.by) && record.by === askerId(user);
export const askerId = (user) => user?.oid || user?.sub || null;

/**
 * The record as the Drafts page reads it, or null. The replaced text stays on
 * the server; the page only needs to know there is one to go back to. Without
 * a `viewer` who asked for it, the private parts are left out.
 */
export function writerView(doc = {}, viewer = null, nowMs = Date.now()) {
  const record = doc?.draftWriter;
  if (!isObject(record)) return null;
  const dead = record.status === 'running' && !isLiveRun(record, nowMs);
  const mine = isAsker(record, viewer);
  return {
    status: dead ? 'failed' : record.status || null,
    mode: record.request?.mode || null,
    error: dead ? 'The writer stopped before it finished. Your draft was not changed. Try again.' : record.error || null,
    url: mine ? record.request?.url || null : null,
    answers: (mine && record.answers) || {},
    noteIds: (mine && record.noteIds) || [],
    suggestion: (mine && record.suggestion) || null,
    issues: record.issues || [],
    references: Array.isArray(record.references) ? record.references : [],
    referencesNote: record.referencesNote || null,
    previous: record.previous ? { title: record.previous.title || '', savedAt: record.previous.savedAt || null } : null,
    finishedAt: record.finishedAt || null,
  };
}
