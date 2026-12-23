/**
 * application-state.js: the application states, what is stored about one,
 * and the completion percentage the open states follow. lifecycle.js says
 * how the states fit together; this file and program-state.js are its parts.
 * Pure: the caller reads the records.
 */
import { computeReadiness } from './readiness.js';

/** The states the platform sets from the completion percentage. */
export const OPEN_STATES = Object.freeze(['interested', 'preparing', 'ready']);
/** The states that end an application and turn the record into a profile repository. */
export const DECIDED_STATES = Object.freeze(['accepted', 'denied']);
export const APPLICATION_STATES = Object.freeze([...OPEN_STATES, 'submitted', ...DECIDED_STATES]);

export const PROGRAM_STATES = Object.freeze(['none', 'active', 'renewal_due', 'expired', 'denied']);
/** The program states in which the membership is held today. */
export const HELD_PROGRAM_STATES = Object.freeze(['active', 'renewal_due']);

export const PREPARING_AT = 25;
export const READY_AT = 90;
export const RENEWAL_DUE_DAYS = 60;
/** The value of `stateModel` on a record written in this shape. */
export const STATE_MODEL = 2;

/** The most finished cycles one record keeps, and the most history rows. */
export const PAST_CYCLES_MAX = 20;
export const HISTORY_MAX = 500;

const LEGACY_SUBMITTED = ['submitted', 'under_review'];
/** The earlier statuses that meant the membership was won. */
const LEGACY_HELD = ['accepted', 'active', 'renewal_due', 'renewed'];

const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The membership the owner had set on a program before the platform worked
 * it out. programsWithState keeps it as `legacyMembership` when it replaces
 * `membershipStatus` with the state worked out, so both a stored program
 * and an answered one read the same here.
 */
export const legacyMembership = (program) => {
  if (!program) return null;
  // Once a program has been answered with its state worked out, `membershipStatus` is that state: never read it as the old word.
  return Object.hasOwn(program, 'legacyMembership')
    ? program.legacyMembership
    : (program.membershipStatus ?? null);
};

/**
 * What is stored about an application's state: `submitted`, `accepted`,
 * `denied`, or `open` (the platform works out which of the three open
 * states it is). `program` is read only for a record from before this model.
 */
export function storedState(application, program = null) {
  const status = application?.status;
  if (application?.stateModel === STATE_MODEL) {
    return status === 'submitted' || DECIDED_STATES.includes(status) ? status : 'open';
  }
  const legacy = legacyMembership(program);
  if (legacy === 'active' || LEGACY_HELD.includes(status)) return 'accepted';
  if (legacy === 'denied' || status === 'denied') return 'denied';
  return LEGACY_SUBMITTED.includes(status) ? 'submitted' : 'open';
}

/** Whether a stored answer says anything: for link rows, at least one row with a URL. */
function isAnswered(question, text) {
  if (!text) return false;
  if (question.kind !== 'links') return true;
  try {
    const rows = JSON.parse(text);
    return Array.isArray(rows) && rows.some((row) => row && row.url);
  } catch {
    return false;
  }
}

/**
 * How complete an application is, as a percentage: the readiness score (the
 * share of the program's requirements met by evidence on file in the twelve
 * months ending today) and the share of the program's questions that are
 * answered, averaged. A program with no questions is scored on evidence
 * alone, one with no requirements on answers alone, one with neither is 0.
 */
export function completion(program, application, evidence, { today = null, parent = null } = {}) {
  const requirements = listOf(program?.requirements);
  const questions = listOf(program?.applicationQuestions);
  const answers = new Map(listOf(application?.responses).map((r) => [r.questionId, r.text || '']));
  const answered = questions.filter((q) => isAnswered(q, answers.get(q.id))).length;
  const evidencePart = requirements.length
    ? computeReadiness(program, evidence, { today, parent }).score
    : null;
  const answersPart = questions.length ? Math.round((answered / questions.length) * 100) : null;
  const parts = [evidencePart, answersPart].filter((part) => part !== null);
  const percent = parts.length
    ? Math.round(parts.reduce((sum, part) => sum + part, 0) / parts.length)
    : 0;
  return { percent, evidence: evidencePart, answers: answersPart, answered, questions: questions.length };
}

/** The open state a completion percentage means. */
export function openStateFor(percent) {
  if (percent >= READY_AT) return 'ready';
  return percent >= PREPARING_AT ? 'preparing' : 'interested';
}

/** The moves the owner may make from each stored state. */
const MOVES = Object.freeze({
  open: ['submitted'],
  submitted: ['preparing', 'accepted', 'denied'],
  accepted: [],
  denied: [],
});
/** Moves that only correct a mistake; they need the override a super admin sends from Settings. */
const CORRECTIONS = Object.freeze({
  open: [],
  submitted: [],
  accepted: ['submitted', 'denied'],
  denied: ['submitted', 'accepted'],
});

export const movesFrom = (state) => MOVES[state] || [];
export const correctionsFrom = (state) => CORRECTIONS[state] || [];
