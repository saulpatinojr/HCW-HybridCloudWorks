/**
 * session-catalog/lists.js — the fixed lists a Session Catalog entry chooses
 * from (#2161). It imports nothing, so the browser's copy
 * (frontend/src/pages/admin/sessionCatalog/catalogModel.js) can be held to it
 * by a test that reads this file.
 */
export const STATUSES = Object.freeze(['primary', 'alternate', 'supporting', 'retired']);
export const LEVELS = Object.freeze([100, 200, 300, 400]);
export const FORMATS = Object.freeze([
  'session',
  'lightning',
  'workshop',
  'panel',
  'keynote',
  'demo',
  'other',
]);

/** The canonical list of session focus areas (tracks). */
export const TRACKS = Object.freeze([
  'Cloud Infrastructure',
  'Architecture',
  'Migration and Modernization',
  'Networking',
  'Security and Identity',
  'Management and Governance',
  'DevOps and Automation',
  'Data and AI',
  'Developer',
  'Career and Community',
]);

/** Kept only in the admin portal: never meant for a form, a committee or the site. */
export const INTERNAL_FIELDS = Object.freeze(['titleRationale', 'acceptanceScore', 'reviewerNotes']);

export const SHORT_750_MAX = 750;

/**
 * SESSION PROFILES (#2451, design: docs/architecture/session-profiles.md).
 * The profile sheet's submission tracker: where a talk was sent and what came
 * back. `submitted` covers "submitted" and "pending", one state on the sheet.
 * The words the owner sees are the page's (catalogModel.js TRACKER_LABELS).
 */
export const TRACKER_STATUSES = Object.freeze(['planned', 'submitted', 'approved', 'not_approved']);

/**
 * The checklist a new profile starts with. PLACEHOLDER ITEMS: the owner gives
 * the real list from their sheet (owner decision D4 in the design note); until
 * then these stand in. An item the owner adds has a key starting `own-`.
 */
export const PROFILE_CHECKLIST = Object.freeze([
  Object.freeze({ key: 'short-abstract-length', label: 'Short abstract within its word count' }),
  Object.freeze({ key: 'full-description-length', label: 'Full description within its word count' }),
  Object.freeze({ key: 'three-objectives', label: 'Exactly three learning objectives' }),
  Object.freeze({ key: 'speaker-current', label: 'Speaker bio and headshot current' }),
  Object.freeze({ key: 'demo-tested', label: 'Demo tested end to end' }),
  Object.freeze({ key: 'committee-note-reviewed', label: 'Program-committee note reviewed' }),
]);

/** The limits of a profile, shared with the page. */
export const PROFILE_LIMITS = Object.freeze({
  checklistItems: 30,
  trackerRows: 50,
  venueChars: 200,
  checklistLabelChars: 200,
  /** The sheet PDF: one file, PDF only, at most 10 MB (owner decision D5). */
  sheetBytes: 10 * 1024 * 1024,
  /** How far Based on is followed before a save is refused as a possible loop. */
  basedOnSteps: 20,
});
