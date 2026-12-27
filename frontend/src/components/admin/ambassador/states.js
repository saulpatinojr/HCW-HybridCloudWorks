/**
 * The Ambassador states (owner instructions 2026-12-23): the six application
 * states, the five program states, and what the page may read from what the
 * API works out. The API's lifecycle.js is the authority. ambassadorModel.js
 * re-exports everything here, so the rest of the page imports from there.
 */
import { statusTable } from '@/lib/status';

/**
 * StatusBadge input per application state (the API's lifecycle.js is the
 * authority). The first three are set by the platform from a completion
 * percentage; Submitted, Accepted and Denied are the owner's to confirm.
 */
export const AMBASSADOR_STATUS = statusTable({
  interested: ['Interested', 'muted', 'The starting state: under 25% complete.'],
  preparing: ['Preparing', 'warn', 'At least 25% complete: evidence on file and answers written.'],
  ready: ['Ready', 'ok', 'At least 90% complete; confirm it once it is sent.'],
  submitted: ['Submitted', 'warn', 'Sent to the program and frozen as it was sent.'],
  accepted: ['Accepted', 'ok', 'Accepted: this record is now the program’s profile repository.'],
  denied: ['Denied', 'bad', 'Refused: kept as a profile repository until the window opens again.'],
});

/** The states in the order an application meets them: the table's key order. */
export const APPLICATION_STATUSES = Object.freeze(Object.keys(AMBASSADOR_STATUS));

/** The states the platform sets from the completion percentage. */
export const OPEN_STATES = Object.freeze(['interested', 'preparing', 'ready']);

/**
 * How a state from before the current six reads, for a server that has not
 * been deployed with them yet and for old history rows.
 */
const EARLIER_STATES = Object.freeze({
  under_review: 'submitted',
  active: 'accepted',
  renewal_due: 'accepted',
  renewed: 'accepted',
  expired: 'interested',
  withdrawn: 'interested',
});

/** A state as one of the current six. */
export const currentState = (status) =>
  APPLICATION_STATUSES.includes(status) ? status : EARLIER_STATES[status] || 'interested';

/**
 * A program's state: where the owner stands with it. Never set by hand; the
 * API works it out from the application's state and dates and answers it as
 * `membership` (mirrors PROGRAM_STATES in the API's lifecycle.js).
 */
export const MEMBERSHIP_STATUS = statusTable({
  none: ['Not a member', 'muted', 'Not held: no application has been Accepted.'],
  active: [
    'Active',
    'ok',
    'Held: the application was Accepted, or the program has members from day one.',
  ],
  renewal_due: ['Renewal due', 'warn', 'Held, and the end or renewal date is within 60 days.'],
  expired: ['Expired', 'off', 'The end or renewal date passed with no new application submitted.'],
  denied: ['Denied', 'bad', 'Refused; a new application can start when the window opens again.'],
});
export const MEMBERSHIP_STATUSES = Object.freeze(Object.keys(MEMBERSHIP_STATUS));

/** The program states in which the membership is held today. */
export const HELD_MEMBERSHIPS = Object.freeze(['active', 'renewal_due']);

/**
 * A program's state. From the API's `membership` when it sends one; from a
 * server that does not yet, the membership stored on the program, read as
 * the nearest current state.
 */
export function membershipOf(program) {
  const state = program?.membership?.state ?? program?.membershipStatus;
  return MEMBERSHIP_STATUSES.includes(state) ? state : 'none';
}

/** Whether the membership is held today (Active, or Renewal due). */
export const isHeld = (program) => HELD_MEMBERSHIPS.includes(membershipOf(program));

/**
 * Whether the server works the states out (it answers `lifecycle` on an
 * application and `membership` on a program). Until the server deploy that
 * carries them, the page shows states and offers no state change.
 */
export const hasLifecycle = (application) => application?.lifecycle?.model === 2;
export const serverWorksStates = (programs) =>
  (programs || []).length > 0 && (programs || []).every((p) => Boolean(p.membership));

/**
 * The record's mode: an application, or (once Accepted or Denied) the
 * program's profile repository. Only the server says so: against a server
 * that does not work the states out yet, every record keeps the full
 * application workspace it had, so nothing is hidden while the deploy waits.
 */
export const isProfile = (application) => application?.lifecycle?.mode === 'profile';

/** A Submitted application is frozen: only its state can change. */
export const isFrozen = (application) => Boolean(application?.lifecycle?.frozen);

export function ambassadorStatusInfo(status) {
  return AMBASSADOR_STATUS[currentState(status)];
}

/** The moves the owner may make from where an application stands (the API lists them). */
export function allowedTransitions(application) {
  return application?.lifecycle?.moves || [];
}

/** Moves that only correct a decision; a super admin makes them from Settings. */
export function allowedCorrections(application) {
  return application?.lifecycle?.corrections || [];
}

/** States that mean an application is being worked on or is waiting for an answer. */
export const PURSUING_STATUSES = Object.freeze([...OPEN_STATES, 'submitted']);
