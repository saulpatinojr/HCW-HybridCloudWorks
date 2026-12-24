/**
 * An application's written answers filled from a document's reading
 * (2026-12-24): which questions a reading is asked, and how its answers go
 * into `responses[]`. Only questions answered in free text are asked: a
 * choice, a yes or no, a link, a profile field and tagged activities are the
 * owner's to give. The rule for what a reading may write is scanFill.js. No
 * React; applicationScan.test.js pins it.
 */
import { fillBoxes } from '@/components/admin/shared/vault-files/scanFill';
import { scanQuestions } from '@/components/admin/shared/vault-files/documentScan';

/** The most a row of the free list takes (its box stops there); a longer answer is not used. */
export const RESPONSE_MAX = 4000;

const guidedQuestions = (program) =>
  Array.isArray(program?.applicationQuestions) ? program.applicationQuestions : [];

/** Is this application answered through the program's official question list? */
export const isGuided = (program) => guidedQuestions(program).length > 0;

const isFreeText = (question) => !question.kind || question.kind === 'text';
const rowId = (index) => `row-${index}`;

function helpOf(question) {
  const limit = question.maxChars ? `At most ${question.maxChars} characters.` : '';
  return [question.hint, limit].filter(Boolean).join(' ');
}

/**
 * What a reading is asked, as `{ id, label, help }`. With an official list:
 * its free-text questions. Without one: each row of the free list that has a
 * question typed in, named by its place in the list.
 */
export function questionsToAsk(program, responses) {
  if (isGuided(program)) {
    return scanQuestions(
      guidedQuestions(program)
        .filter(isFreeText)
        .map((question) => ({ id: question.id, label: question.prompt, help: helpOf(question) }))
    );
  }
  return scanQuestions(
    (responses || []).map((row, index) => ({ id: rowId(index), label: row.questionId }))
  );
}

const found = (answers, tooLong) =>
  Object.fromEntries(
    (Array.isArray(answers) ? answers : [])
      .filter((answer) => typeof answer?.questionId === 'string' && typeof answer.text === 'string')
      .map((answer) => [answer.questionId, tooLong(answer) ? '' : answer.text])
  );

function words({ filled, kept }, skipped) {
  const count = (n) => `${n} ${n === 1 ? 'answer' : 'answers'}`;
  const first = filled.length
    ? `Filled from this document: ${count(filled.length)}.`
    : 'Nothing new was filled from this document.';
  const left = kept.length ? ` Already answered, left as it was: ${kept.length}.` : '';
  const long = skipped ? ` Too long for its question, not used: ${skipped}.` : '';
  return `${first}${left}${long}`;
}

function fillGuided(program, responses, wrote, answers, from) {
  const asked = new Map(
    guidedQuestions(program)
      .filter(isFreeText)
      .map((question) => [question.id, question])
  );
  let skipped = 0;
  const picked = found(answers, (answer) => {
    const question = asked.get(answer.questionId);
    const over = Boolean(question?.maxChars) && answer.text.length > question.maxChars;
    if (over) skipped += 1;
    // An answer to a question that was not asked is not used either.
    return over || !question;
  });
  const boxes = Object.fromEntries(responses.map((row) => [row.questionId, row.text || '']));
  const result = fillBoxes(boxes, wrote, picked, from);
  const next = responses
    .map((row) =>
      Object.hasOwn(result.patch, row.questionId)
        ? { ...row, text: result.patch[row.questionId] }
        : row
    )
    .concat(
      Object.entries(result.patch)
        .filter(([questionId]) => !Object.hasOwn(boxes, questionId))
        .map(([questionId, text]) => ({ questionId, text }))
    );
  return { responses: next, wrote: result.wrote, words: words(result, skipped) };
}

const oneLine = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** The rows of a free list by their question, leaving out a question that two rows share. */
function rowsByQuestion(responses) {
  const seen = new Map();
  responses.forEach((row, index) => {
    const question = oneLine(row.questionId);
    if (question) seen.set(question, seen.has(question) ? null : index);
  });
  return new Map([...seen].filter(([, index]) => index !== null));
}

/**
 * A free list has no ids, so a reading names a row by its place when it was
 * asked (`row-N`). Rows can be added, removed or retyped while the answer is
 * awaited, so an answer goes to the row that holds the SAME QUESTION now,
 * wherever it is, and is not used when no row does.
 */
function fillFree(responses, wrote, answers, from, asked) {
  const questionOf = new Map((asked || []).map((question) => [question.id, question.label]));
  const rows = rowsByQuestion(responses);
  let skipped = 0;
  const picked = Object.fromEntries(
    (Array.isArray(answers) ? answers : [])
      .filter((answer) => typeof answer?.questionId === 'string' && typeof answer.text === 'string')
      .map((answer) => {
        const question = questionOf.get(answer.questionId);
        if (!rows.has(question)) return null;
        const over = answer.text.length > RESPONSE_MAX;
        if (over) skipped += 1;
        return [question, over ? '' : answer.text];
      })
      .filter(Boolean)
  );
  const boxes = Object.fromEntries(
    [...rows].map(([question, index]) => [question, responses[index].text || ''])
  );
  const result = fillBoxes(boxes, wrote, picked, from);
  const next = responses.map((row) => {
    const question = oneLine(row.questionId);
    return rows.has(question) && Object.hasOwn(result.patch, question)
      ? { ...row, text: result.patch[question] }
      : row;
  });
  return { responses: next, wrote: result.wrote, words: words(result, skipped) };
}

/**
 * Put one reading's answers into the responses.
 * @param {{ answers: object[], from: string, asked?: object[] }} reading the model's answers, the document
 *   read (its reference key), and the questions that were sent with it (`questionsToAsk`)
 * @returns {{ responses: object[], wrote: object, words: string }}
 */
export function fillResponses(program, responses, wrote, { answers, from, asked }) {
  const held = responses || [];
  return isGuided(program)
    ? fillGuided(program, held, wrote, answers, from)
    : fillFree(held, wrote, answers, from, asked);
}
