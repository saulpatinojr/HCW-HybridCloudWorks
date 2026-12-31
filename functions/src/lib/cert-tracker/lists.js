/**
 * cert-tracker/lists.js: the fixed lists a Cert Tracker record chooses from
 * (#2436, design: docs/architecture/cert-tracker.md).
 *
 * It imports nothing, so the browser's copy (T3) can be held to it by a test
 * that reads this file, the way the Session Catalog's lists are.
 *
 * All examples in this folder are made up ("Example Cloud Associate",
 * EX-100, "Example Vendor"); no real holding is named anywhere.
 */

/**
 * The lowest role that may read or change a record: the owner's own. Owner
 * decision 1 of the design note (2026-12-28). No agent key reaches any route.
 */
export const TRACKER_ROLE = 'super_admin';

/** `earn` works toward a certification not yet held; `renewal` renews one already earned. */
export const KINDS = Object.freeze(['earn', 'renewal']);

/** Where the current attempt is. */
export const STATUSES = Object.freeze([
  'holding',
  'studying',
  'scheduled',
  'passed',
  'failed',
  'expired-unused',
]);

/** A record still being worked on: shown in the Queue and counted for deadlines. */
export const OPEN_STATUSES = Object.freeze(['holding', 'studying', 'scheduled', 'failed']);

/** The statuses a new record may start in. */
export const START_STATUSES = Object.freeze(['holding', 'studying', 'scheduled']);

/**
 * The statuses an ordinary save may move to from each status. `passed` and
 * `failed` are reached only through the pass and fail actions (T4), so they
 * appear here as targets of no ordinary save. A status may always stay as it is.
 */
export const SAVE_TRANSITIONS = Object.freeze({
  holding: Object.freeze(['studying', 'scheduled', 'expired-unused']),
  studying: Object.freeze(['scheduled', 'expired-unused']),
  scheduled: Object.freeze(['studying']),
  passed: Object.freeze([]),
  failed: Object.freeze(['studying', 'scheduled', 'expired-unused']),
  'expired-unused': Object.freeze(['holding']),
});

/** The statuses only an action may set, and the action's name for the refusal sentence. */
export const ACTION_STATUSES = Object.freeze({ passed: 'Mark as passed', failed: 'Record a fail' });

/** How a voucher (any grant of access) was obtained. */
export const OBTAINED_VIA = Object.freeze([
  'voucher',
  'portal-preapproval',
  'course-registration',
  'renewal-eligibility',
  'paid',
]);

/** Where a voucher can be found again. */
export const SOURCE_KINDS = Object.freeze(['mailbox', 'vendor-portal', 'other']);

/** Only a `live` voucher raises a deadline. */
export const VOUCHER_STATUSES = Object.freeze(['live', 'used', 'expired']);

/** How an exam attempt went. Attempts are added by the pass and fail actions only. */
export const ATTEMPT_RESULTS = Object.freeze(['passed', 'failed']);

/**
 * The six kinds of deadline. Each has its label on screen, where it is kept,
 * and how many days before the date it starts warning. `renewalDue` is read
 * live from the linked Certifications record and never stored here. The
 * portal check is a reminder to go and look, not a deadline, so it is never
 * sorted among the dated ones (`dated: false`).
 */
export const DEADLINE_KINDS = Object.freeze([
  Object.freeze({ kind: 'bookingDeadline', label: 'Book by', keptOn: 'voucher', field: 'bookingDeadline', warnDays: 21, dated: true }),
  Object.freeze({ kind: 'eligibilityExpiry', label: 'Voucher expires', keptOn: 'voucher', field: 'expires', warnDays: 30, dated: true }),
  Object.freeze({ kind: 'courseAccessExpiry', label: 'Course access ends', keptOn: 'record', field: 'courseAccessExpiry', warnDays: 30, dated: true }),
  Object.freeze({ kind: 'examDate', label: 'Exam', keptOn: 'record', field: 'examDate', warnDays: 7, dated: true }),
  Object.freeze({ kind: 'renewalDue', label: 'Renewal due', keptOn: 'certification', field: 'renewalDate', warnDays: 60, dated: true }),
  Object.freeze({ kind: 'portalCheckDate', label: 'Check the portal', keptOn: 'voucher', field: 'portalCheckDate', warnDays: 0, dated: false }),
]);

/** The dates kept on the record itself (`dates`), not on a voucher. */
export const RECORD_DATE_FIELDS = Object.freeze(['courseAccessExpiry', 'examDate']);

/** The three content ticks: the owner's own notes, never ticked by the server. */
export const CONTENT_HOOKS = Object.freeze(['blogDraft', 'socialPost', 'brainNotes']);

/** How far **Checked today** moves a portal check, and the day the form fills in. */
export const PORTAL_CHECK_STEP_DAYS = 14;

/** A deadline this close turns red on the Page. */
export const URGENT_DAYS = 7;

export const LIMITS = Object.freeze({
  name: 200,
  vendor: 100,
  examCode: 40,
  place: 200,
  notes: 4000,
  vouchers: 20,
  attempts: 10,
  sparks: 500,
  sparkText: 280,
  sparkMinutes: 1440,
  voucherLabel: 100,
  mailbox: 100,
  folder: 200,
  portal: 100,
  hint: 300,
  domains: 20,
  domain: 60,
  resources: 50,
  resourceLabel: 200,
  hookNote: 500,
  url: 2048,
  ref: 200,
});
