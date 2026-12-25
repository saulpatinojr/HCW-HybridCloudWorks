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
import {
  DECIDED_STATES,
  STATE_MODEL,
  completion,
  correctionsFrom,
  movesFrom,
  openStateFor,
  storedState,
} from './application-state.js';
import { newCycleGate } from './program-state.js';
import { effectiveDeadline, followsProgram } from './deadline.js';

export * from './application-state.js';
export * from './program-state.js';

/**
 * An application as the routes answer it: its state worked out, and
 * `lifecycle` saying which mode the record is in and what may be done next.
 * `evidence` may be null when the caller did not read it; an open
 * application then reads as Interested with no percentage.
 *
 * `submissionDeadline` is answered as the date that applies today: the
 * program's closing date while the application follows it (deadline.js), and
 * `deadlineFollowsProgram` says whether it does. `deadlineFromProgram`, the
 * server's own note of what the program wrote, is left out.
 */
export function applicationView(application, { program = null, evidence = null, today, parent = null }) {
  const state = storedState(application, program);
  const open = state === 'open';
  const progress = open && evidence ? completion(program, application, evidence, { today, parent }) : null;
  const gate = newCycleGate(application, state, today);
  const { deadlineFromProgram: _mark, ...stored } = application;
  return {
    ...stored,
    submissionDeadline: effectiveDeadline(application, program, today),
    deadlineFollowsProgram: followsProgram(application, program),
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
