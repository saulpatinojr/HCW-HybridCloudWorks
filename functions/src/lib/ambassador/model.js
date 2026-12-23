/**
 * Ambassador model (ADR 0033 §4, the Spotlight slice): the container, the
 * status machine and the two primitives every other ambassador module reads
 * a date or a URL with. No I/O here; lib/ambassador.js re-exports it all.
 */

export const CONTAINER = 'ambassador';

export const NOT_PROVISIONED = Object.freeze({
  code: 'NOT_PROVISIONED',
  message: 'Run terraform apply for the ambassador container',
});

/**
 * The states an application can be in (lifecycle.js says how each is
 * reached). The first three are set by the platform from a completion
 * percentage; Submitted, Accepted and Denied are the owner's to confirm.
 */
export const APPLICATION_STATUSES = Object.freeze([
  'interested',
  'preparing',
  'ready',
  'submitted',
  'accepted',
  'denied',
]);

/**
 * Where the owner stands with a program, as a fact about the PROGRAM rather
 * than a step of an application. Never set by hand: lifecycle.js works it
 * out from the application's state and dates, and the routes answer it as
 * `membershipStatus`. `none` is "not a member".
 */
export const MEMBERSHIP_STATUSES = Object.freeze([
  'none',
  'active',
  'renewal_due',
  'expired',
  'denied',
]);

/**
 * A program may be additional to another (`parentProgramId`): a role open
 * only to the parent program's members (owner request 2026-10-05). The
 * child's requirements and questions are the extra ones, and they apply
 * (its card shows, its application may start) only while the parent's
 * membership is held: Active, or Renewal due, which is still held.
 */
export const UNLOCKING_MEMBERSHIPS = Object.freeze(['active', 'renewal_due']);

/**
 * Whether `program` is gated behind a parent and, if so, whether the parent
 * unlocks it today. `parent` is the parent program with its state worked
 * out (lifecycle.js, programsWithState), or null when the id names nothing
 * (the gate then stays shut and says why).
 */
export function programGate(program, parent) {
  if (!program?.parentProgramId) return { gated: false, unlocked: true, parent: null };
  const membershipStatus = MEMBERSHIP_STATUSES.includes(parent?.membershipStatus)
    ? parent.membershipStatus
    : 'none';
  return {
    gated: true,
    unlocked: Boolean(parent) && UNLOCKING_MEMBERSHIPS.includes(membershipStatus),
    parent: {
      id: program.parentProgramId,
      name: parent?.name || null,
      membershipStatus,
    },
  };
}

export const EVIDENCE_SOURCES = Object.freeze([
  'speaking',
  'certifications',
  'content',
  'listen-and-learn',
  'labs',
  'newsletter',
  'manual',
]);

export const VERIFICATION_STATUSES = Object.freeze(['unverified', 'verified']);

/**
 * How a program's official application question is answered, so the guided
 * workspace renders each the way the form asks it: a profile field (typed by
 * hand, never prefilled), free text with a limit, one choice, yes or no, a
 * URL, a frequency grid (one choice per row), repeatable network + URL rows,
 * or activities tagged from the application's attached evidence.
 */
export const QUESTION_KINDS = Object.freeze([
  'profile',
  'text',
  'choice',
  'yesno',
  'url',
  'scale',
  'links',
  'activities',
]);

/** Readiness units: a requirement counts evidence items, or sums their `metrics.credits`. */
export const SCORING_UNITS = Object.freeze(['credits']);

/**
 * The periods a program's `upkeep` counts in: a calendar quarter or a
 * calendar year. Upkeep is a held membership's activity requirement,
 * apart from the requirements an application is scored against.
 */
export const UPKEEP_PERIODS = Object.freeze(['quarter', 'year']);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` naming a real day, or null. A full ISO timestamp keeps its day. */
export function toCalendarDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const head = text.slice(0, 10);
  if (!ISO_DATE.test(head)) return null;
  const [y, m, d] = head.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return new Date(ms).toISOString().slice(0, 10) === head ? head : null;
}

export function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
