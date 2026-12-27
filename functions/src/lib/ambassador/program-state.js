/**
 * program-state.js: a program's state, worked out from its application's
 * state and the dates of the cycle that last ended in a decision.
 * lifecycle.js says how the states fit together; this is one of its parts.
 */
import { toCalendarDate } from './model.js';
import { isMemberFromStart } from './joining-rule.js';
import {
  DECIDED_STATES,
  RENEWAL_DUE_DAYS,
  legacyMembership,
  storedState,
} from './application-state.js';

const DAY_MS = 86_400_000;
const listOf = (value) => (Array.isArray(value) ? value : []);

/** Whole days from `today` to `day`; null when either is not a date. */
function daysBetween(today, day) {
  const from = toCalendarDate(today);
  const to = toCalendarDate(day);
  if (!from || !to) return null;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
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
  if (!application) return storedMembershipCycle(program);
  const kept = keptCycle(application);
  if (state === 'accepted') return { state, ...cycleDates(application) };
  if (state !== 'denied') return kept;
  // A refused renewal does not end a membership that is still running: the
  // accepted cycle stays the standing one until its own date has passed.
  const running = kept?.state === 'accepted' && stillRunning(kept, today);
  return running ? kept : { state, ...cycleDates(application) };
}

/** The cycle kept as `standing` when a new application started in the record, or null. */
function keptCycle(application) {
  const { standing } = application;
  return DECIDED_STATES.includes(standing?.state)
    ? { state: standing.state, ...cycleDates(standing) }
    : null;
}

/** For a program with no application: the membership stored before the states were worked out, with no dates. */
function storedMembershipCycle(program) {
  const legacy = legacyMembership(program);
  if (legacy === 'active') return { state: 'accepted', ...cycleDates(null) };
  return legacy === 'denied' ? { state: 'denied', ...cycleDates(null) } : null;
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
  // A member from the first day holds the membership with no application behind it (joining-rule.js).
  if (isMemberFromStart(program)) {
    return { ...none, state: 'active', startDate: toCalendarDate(program.joining.since) };
  }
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
