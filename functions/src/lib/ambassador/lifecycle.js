/**
 * lifecycle.js: how an application's state and a program's state are worked
 * out (owner instructions 2026-12-23). Pure: the caller reads the records.
 *
 * THE APPLICATION STATE is the one input.
 *
 *   interested, preparing, ready   set by the platform from a completion
 *       percentage (the evidence on file and the answers written):
 *       Preparing from 25%, Ready from 90%. Nobody sets these by hand, and
 *       they are worked out on every read, never stored.
 *   submitted   set by the owner, who confirms the application was sent.
 *       The application is then frozen with that timestamp: nothing in it
 *       can change except its state, back to Preparing (which reopens it),
 *       or on to Accepted or Denied.
 *   accepted, denied   set by the owner. Either one ends the application's
 *       life as an application: it becomes the program's PROFILE REPOSITORY,
 *       a vault for dates and documents with no percentage and no shifting
 *       state. Accepted carries a start and an end date (a renewal date is
 *       optional); Denied carries an end date, the day a new application may
 *       start.
 *
 * THE PROGRAM STATE is never set by hand. It follows the application state
 * and the dates of the cycle that last ended in a decision ("the standing
 * cycle"): Not a member until Accepted makes it Active; Renewal due from 60
 * days before the end date (or the renewal date, when there is one); Expired
 * from the day after that date unless a new application is Submitted by
 * then; Denied until the end date, when the window opens again.
 *
 * ONE RECORD, TWO MODES. A program has one application record. Starting a
 * new application (a renewal, or a new try after a refusal) files the
 * finished cycle inside the record (`pastCycles[]`), keeps its dates as
 * `standing`, and reopens the same record as an application again.
 *
 * RECORDS FROM BEFORE THIS MODEL carry no `stateModel`. They are read by
 * the membership the owner had set on the program and by their own earlier
 * status (Active on either reads as Accepted, Denied as Denied), and written
 * in the current shape on their next save, which keeps the earlier status
 * as `statusBefore`.
 */
import { toCalendarDate } from './model.js';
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

const DAY_MS = 86_400_000;
const LEGACY_SUBMITTED = ['submitted', 'under_review'];
/** The earlier statuses that meant the membership was won. */
const LEGACY_HELD = ['accepted', 'active', 'renewal_due', 'renewed'];

const listOf = (value) => (Array.isArray(value) ? value : []);

/** Whole days from `today` to `day`; null when either is not a date. */
function daysBetween(today, day) {
  const from = toCalendarDate(today);
  const to = toCalendarDate(day);
  if (!from || !to) return null;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * The membership the owner had set on a program before the platform worked
 * it out. programsWithState keeps it as `legacyMembership` when it replaces
 * `membershipStatus` with the state worked out, so both a stored program
 * and an answered one read the same here.
 */
const legacyMembership = (program) => {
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

const cycleDates = (source) => ({
  startDate: source?.startDate || null,
  expirationDate: source?.expirationDate || null,
  renewalDate: source?.renewalDate || null,
});

/**
 * The cycle a program's state is read from: the application itself while it
 * is Accepted or Denied; otherwise the last cycle that ended in a decision
 * (`standing`); for a program with no application, the membership stored
 * before this model, with no dates. Null when there is none.
 */
function standingCycle(program, application, state, today) {
  if (application) {
    const kept = DECIDED_STATES.includes(application.standing?.state)
      ? { state: application.standing.state, ...cycleDates(application.standing) }
      : null;
    if (state === 'accepted') return { state, ...cycleDates(application) };
    // A refused renewal does not end a membership that is still running: the
    // accepted cycle stays the standing one until its own date has passed.
    if (state === 'denied') {
      return kept?.state === 'accepted' && stillRunning(kept, today)
        ? kept
        : { state, ...cycleDates(application) };
    }
    return kept;
  }
  const legacy = legacyMembership(program);
  if (legacy === 'active') return { state: 'accepted', ...cycleDates(null) };
  if (legacy === 'denied') return { state: 'denied', ...cycleDates(null) };
  return null;
}

/** Whether an accepted cycle's renewal or end date is today or later (or it has none). */
function stillRunning(cycle, today) {
  const left = daysBetween(today, cycle.renewalDate || cycle.expirationDate);
  return left === null || left >= 0;
}

/** The program state an Accepted cycle means on `today`. */
function heldState(due, today, submitted) {
  const left = daysBetween(today, due);
  if (left === null) return 'active';
  // Past the date: Expired from the following day, unless a new application is Submitted and waiting.
  if (left < 0) return submitted ? 'renewal_due' : 'expired';
  return left <= RENEWAL_DUE_DAYS ? 'renewal_due' : 'active';
}

/**
 * A program's state on `today`, with the dates it was read from.
 *
 * @returns {{ state: string, startDate: string|null, endDate: string|null,
 *   renewalDate: string|null, due: string|null, daysLeft: number|null,
 *   needsDates: boolean, opens: string|null }}
 *   `due` is the date Renewal due and Expired count from (the renewal date,
 *   or the end date); `opens` is the day a new application may start after a
 *   refusal; `needsDates` says the cycle lacks a date the state depends on.
 */
export function programState({ program = null, application = null, today }) {
  const state = application ? storedState(application, program) : null;
  const cycle = standingCycle(program, application, state, today);
  const none = {
    state: 'none',
    startDate: null,
    endDate: null,
    renewalDate: null,
    due: null,
    daysLeft: null,
    needsDates: false,
    opens: null,
  };
  if (!cycle) return none;
  const endDate = toCalendarDate(cycle.expirationDate);
  if (cycle.state === 'denied') {
    const left = daysBetween(today, endDate);
    // The window opens on the end date; with no end date it is not known when.
    if (left !== null && left <= 0) return none;
    return { ...none, state: 'denied', endDate, opens: endDate, daysLeft: left, needsDates: !endDate };
  }
  const startDate = toCalendarDate(cycle.startDate);
  const renewalDate = toCalendarDate(cycle.renewalDate);
  const due = renewalDate || endDate;
  return {
    state: heldState(due, today, state === 'submitted'),
    startDate,
    endDate,
    renewalDate,
    due,
    daysLeft: daysBetween(today, due),
    needsDates: !startDate || !endDate,
    opens: null,
  };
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

/**
 * When a new application may start in a record that is Accepted or Denied:
 * at once after Accepted; after Denied, from the end date. `{ allowed,
 * opens }`, where `opens` is the date it waits for, or null.
 */
export function newCycleGate(application, state, today) {
  if (!DECIDED_STATES.includes(state)) return { allowed: false, opens: null };
  if (state === 'accepted') return { allowed: true, opens: null };
  const opens = toCalendarDate(application?.expirationDate);
  const left = daysBetween(today, opens);
  return { allowed: left !== null && left <= 0, opens };
}

/**
 * An application as the routes answer it: its state worked out, and
 * `lifecycle` saying which mode the record is in and what may be done next.
 * `evidence` may be null when the caller did not read it; an open
 * application then reads as Interested with no percentage.
 */
export function applicationView(application, { program = null, evidence = null, today, parent = null }) {
  const state = storedState(application, program);
  const open = state === 'open';
  const progress = open && evidence ? completion(program, application, evidence, { today, parent }) : null;
  const gate = newCycleGate(application, state, today);
  return {
    ...application,
    status: open ? openStateFor(progress?.percent ?? 0) : state,
    lifecycle: {
      model: STATE_MODEL,
      mode: DECIDED_STATES.includes(state) ? 'profile' : 'application',
      frozen: state === 'submitted',
      // A record submitted before the time was kept has only its application date.
      submittedAt:
        state === 'submitted' ? application.submittedAt || application.applicationDate || null : null,
      completion: progress,
      moves: movesFrom(state),
      corrections: correctionsFrom(state),
      canStartNew: gate.allowed,
      startNewOpens: gate.opens,
    },
  };
}

/** The application of each program: the most recently changed one, as there is one per program. */
export function applicationsByProgram(applications) {
  const byProgram = new Map();
  for (const application of listOf(applications)) {
    if (!application || application.softDeletedAt) continue;
    const held = byProgram.get(application.programId);
    if (!held || String(application.updatedAt || '') > String(held.updatedAt || '')) {
      byProgram.set(application.programId, application);
    }
  }
  return byProgram;
}

/**
 * Each program with its state worked out: `membership` (programState) and
 * `membershipStatus`, the state alone, which is what the parent gate, the
 * upkeep rule and the cards read.
 */
export function programsWithState(programs, applications, today) {
  const byProgram = applicationsByProgram(applications);
  return listOf(programs).map((program) => {
    const membership = programState({
      program,
      application: byProgram.get(program.id) || null,
      today,
    });
    return {
      ...program,
      legacyMembership: legacyMembership(program),
      membershipStatus: membership.state,
      membership,
    };
  });
}

/** One stored program with its state worked out, or null when there is none. Reads the applications. */
export async function readProgramWithState(ctx, programId) {
  const program = programId ? await ctx.readKind('program', programId) : null;
  if (!program) return null;
  const applications = await ctx.listKind('application');
  return programsWithState([program], applications, ctx.today())[0];
}
