/**
 * session-catalog/profile.js — the profile sheet of a Session Catalog entry
 * (#2451; design: docs/architecture/session-profiles.md). Pure: no I/O and
 * no logging. The routes are in ./handlers.js.
 *
 * WHAT A PROFILE HOLDS. Only what the catalog entry has no field for: the
 * year the talk was created, the sheet's version (the edition the owner
 * names, not the entry's save counter `version`), the earlier talk it is
 * based on, the pre-submission checklist, the submission tracker, and the
 * details of the stored sheet PDF. Title, abstract, objectives, format,
 * level, track, audience, prerequisites, demo, takeaway, committee note and
 * speaker stay on the entry and are never copied here.
 *
 * ADDITIVE. An entry without a profile is stored and answered exactly as
 * before. `profile` is not one of the entry's FIELDS, so the entry's own save
 * never writes or wipes it; only the profile and sheet routes do.
 *
 * NOTHING HERE IS PUBLIC, and the sheet's place in storage (`blobPath`) is
 * never sent to the browser.
 *
 * WHERE THE PARTS ARE. The checks on a request are in ./profile-checks.js,
 * the Based on link in ./based-on.js and what the page is shown in
 * ./profile-view.js. Import them from here.
 */
import { defaultChecklist } from './profile-checks.js';

export {
  SHEET_VERSION_PATTERN,
  checkChecklist,
  checkSheetVersion,
  checkTracker,
  checkTrackerRow,
  checkYear,
  defaultChecklist,
  readBasedOnId,
  validateProfile,
} from './profile-checks.js';
export { resolveBasedOn } from './based-on.js';
export { countStatuses, toProfileView, toSheetView } from './profile-view.js';

/** A profile with nothing filled in yet: what a first sheet upload starts from. */
export const emptyProfile = () => ({
  yearCreated: null,
  sheetVersion: '',
  basedOn: null,
  checklist: defaultChecklist(),
  tracker: [],
  sheetFile: null,
});
