/**
 * session-catalog/profile-checks.js — the checks on a profile as a request
 * sends it (#2451): the year, the sheet's version, the checklist, the
 * tracker rows and the id Based on names. Pure: no I/O and no logging. What
 * a profile is: ./profile.js, which is also where other files import from.
 */
import { AuthoredError } from '../http/error-response.js';
import { PROFILE_CHECKLIST, PROFILE_LIMITS, TRACKER_STATUSES } from './lists.js';

const fail = (message) => {
  throw new AuthoredError(message);
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isBlank = (v) => v === undefined || v === null || v === '';

export const SHEET_VERSION_PATTERN = /^\d{1,2}\.\d{1,2}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const OWN_KEY_PATTERN = /^own-[a-z0-9-]{1,60}$/;
const DEFAULT_KEYS = new Set(PROFILE_CHECKLIST.map((item) => item.key));

function oneLine(value, name, max) {
  if (isBlank(value)) return '';
  if (typeof value !== 'string') fail(`${name} must be text.`);
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (trimmed.length > max) fail(`${name} is longer than ${max} characters.`);
  return trimmed;
}

/** A whole year from 2000 to next year, or null. */
export function checkYear(value, { nowIso }) {
  if (isBlank(value)) return null;
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  const latest = new Date(nowIso).getUTCFullYear() + 1;
  if (!Number.isInteger(n) || n < 2000 || n > latest) {
    fail(`Year created must be a whole year from 2000 to ${latest}.`);
  }
  return n;
}

/** The sheet's own version, such as 1.0 or 2.1, or ''. */
export function checkSheetVersion(value) {
  const s = oneLine(value, 'Sheet version', 5);
  if (s && !SHEET_VERSION_PATTERN.test(s)) fail('Sheet version must look like 1.0 or 2.1.');
  return s;
}

/** True when the text is a real calendar day written YYYY-MM-DD. */
function isCalendarDay(s) {
  if (!DATE_PATTERN.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * One tracker row, cleaned to exactly its three keys. Any other key that
 * was sent is dropped. A planned row may have no date; any other status
 * needs one, and no date may be more than a day after today.
 */
export function checkTrackerRow(value, name, { nowIso }) {
  if (!isPlainObject(value)) fail(`${name} must be a venue, a date and a status.`);
  const venue = oneLine(value.venue, `${name} venue`, PROFILE_LIMITS.venueChars);
  if (!venue) fail(`${name} needs the vendor or event it was submitted to.`);
  if (!TRACKER_STATUSES.includes(value.status)) {
    fail(`${name} status must be one of: ${TRACKER_STATUSES.join(', ')}.`);
  }
  const status = value.status;
  const submittedOn = oneLine(value.submittedOn, `${name} date`, 10);
  if (submittedOn && !isCalendarDay(submittedOn)) fail(`${name} date must be a day written YYYY-MM-DD.`);
  if (!submittedOn && status !== 'planned') fail(`${name} needs the date it was submitted.`);
  if (submittedOn) {
    const latest = new Date(new Date(nowIso).getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (submittedOn > latest) fail(`${name} date is in the future.`);
  }
  return { venue, submittedOn, status };
}

export function checkTracker(value, { nowIso }) {
  if (isBlank(value)) return [];
  if (!Array.isArray(value)) fail('The submission tracker must be a list.');
  if (value.length > PROFILE_LIMITS.trackerRows) {
    fail(`The submission tracker holds more than ${PROFILE_LIMITS.trackerRows} rows.`);
  }
  return value.map((row, i) => checkTrackerRow(row, `Tracker row ${i + 1}`, { nowIso }));
}

/** The checklist a new profile starts with: every default item, none ticked. */
export const defaultChecklist = () => PROFILE_CHECKLIST.map(({ key, label }) => ({ key, label, done: false }));

/**
 * The checklist as sent: default items keep the label kept in code, and an
 * item of the owner's own has a key starting `own-` and a label. A missing
 * list is the default list; an empty list is the owner removing every item.
 */
export function checkChecklist(value) {
  if (value === undefined || value === null) return defaultChecklist();
  if (!Array.isArray(value)) fail('The checklist must be a list.');
  if (value.length > PROFILE_LIMITS.checklistItems) {
    fail(`The checklist holds more than ${PROFILE_LIMITS.checklistItems} items.`);
  }
  const seen = new Set();
  return value.map((item, i) => {
    const name = `Checklist item ${i + 1}`;
    if (!isPlainObject(item)) fail(`${name} must be a key, a label and a tick.`);
    const key = typeof item.key === 'string' ? item.key : '';
    if (!DEFAULT_KEYS.has(key) && !OWN_KEY_PATTERN.test(key)) {
      fail(`${name} must be one of the standard items or have a key starting own-.`);
    }
    if (seen.has(key)) fail(`${name} repeats an item already on the list.`);
    seen.add(key);
    if (item.done !== undefined && typeof item.done !== 'boolean') fail(`${name} tick must be true or false.`);
    const standard = PROFILE_CHECKLIST.find((d) => d.key === key);
    const label = standard ? standard.label : oneLine(item.label, `${name} label`, PROFILE_LIMITS.checklistLabelChars);
    if (!label) fail(`${name} needs a label.`);
    return { key, label, done: item.done === true };
  });
}

/**
 * What Based on names, as sent: a catalog id, or nothing. The title kept with
 * the link and the time it was made are the server's to fill
 * (resolveBasedOn), never the caller's.
 */
export function readBasedOnId(value, { selfId, slugPattern }) {
  if (isBlank(value)) return null;
  const id = isPlainObject(value) ? value.catalogId : value;
  if (isBlank(id)) return null;
  if (typeof id !== 'string' || !slugPattern.test(id)) fail('Based on must name a catalog entry.');
  if (id === selfId) fail('A session cannot be based on itself.');
  return id;
}

/**
 * The profile fields of a request, checked and tidied. `basedOnId` is the
 * catalog id Based on names, still to be resolved against the store.
 * `sheetFile` is never read from a request: only the sheet routes write it.
 */
export function validateProfile(input, { nowIso, selfId, slugPattern }) {
  if (!isPlainObject(input)) fail('profile must be a set of fields.');
  return {
    yearCreated: checkYear(input.yearCreated, { nowIso }),
    sheetVersion: checkSheetVersion(input.sheetVersion),
    basedOnId: readBasedOnId(input.basedOn, { selfId, slugPattern }),
    checklist: checkChecklist(input.checklist),
    tracker: checkTracker(input.tracker, { nowIso }),
  };
}
