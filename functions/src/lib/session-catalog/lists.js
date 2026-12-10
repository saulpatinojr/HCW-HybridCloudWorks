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
