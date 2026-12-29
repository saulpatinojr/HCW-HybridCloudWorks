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

/**
 * The Based on link to store. A link to the same entry as before is kept as
 * it was, even when that entry has since been deleted (its kept title is the
 * history the sheet shows). A new link must name an entry that exists, takes
 * its title as it is now, and must not lead back to this entry: the chain is
 * followed at most PROFILE_LIMITS.basedOnSteps steps.
 *
 * @param {object} args
 * @param {string|null} args.basedOnId
 * @param {object|null} args.current the stored Based on link, if any
 * @param {string} args.selfId
 * @param {(id: string) => Promise<object|null>} args.readEntry an entry by id, or null
 * @param {string} args.nowIso
 */
export async function resolveBasedOn({ basedOnId, current, selfId, readEntry, nowIso }) {
  if (!basedOnId) return null;
  const kept = current && current.catalogId === basedOnId ? current : null;
  const earlier = await readEntry(basedOnId);
  if (!earlier && !kept) fail('Based on must name an entry that is in the catalog.');
  let next = earlier;
  for (let step = 0; next; step += 1) {
    if (step >= PROFILE_LIMITS.basedOnSteps) {
      fail(`The Based on chain is longer than ${PROFILE_LIMITS.basedOnSteps} steps; check it does not go round in a circle.`);
    }
    const nextId = next.profile?.basedOn?.catalogId;
    if (!nextId) break;
    if (nextId === selfId) fail('Based on would go round in a circle back to this session.');
    next = await readEntry(nextId);
  }
  if (kept) return kept;
  return { catalogId: basedOnId, titleWhenLinked: String(earlier.title ?? ''), linkedAt: nowIso };
}

/** A profile with nothing filled in yet: what a first sheet upload starts from. */
export const emptyProfile = () => ({
  yearCreated: null,
  sheetVersion: '',
  basedOn: null,
  checklist: defaultChecklist(),
  tracker: [],
  sheetFile: null,
});

/** The tracker's statuses counted, every status present with 0 when none. */
export function countStatuses(statuses) {
  const counts = Object.fromEntries(TRACKER_STATUSES.map((s) => [s, 0]));
  for (const s of Array.isArray(statuses) ? statuses : []) if (s in counts) counts[s] += 1;
  return counts;
}

/** What the page is shown of the stored sheet: its name, size and date, never where it is kept. */
export function toSheetView(sheetFile) {
  if (!isPlainObject(sheetFile)) return null;
  return {
    name: String(sheetFile.name ?? ''),
    bytes: Number(sheetFile.bytes) || 0,
    addedAt: sheetFile.addedAt ?? null,
  };
}

/** A stored profile as the page reads it. */
export function toProfileView(profile) {
  const p = isPlainObject(profile) ? profile : {};
  return {
    yearCreated: Number.isInteger(p.yearCreated) ? p.yearCreated : null,
    sheetVersion: typeof p.sheetVersion === 'string' ? p.sheetVersion : '',
    basedOn: isPlainObject(p.basedOn)
      ? {
          catalogId: String(p.basedOn.catalogId ?? ''),
          titleWhenLinked: String(p.basedOn.titleWhenLinked ?? ''),
          linkedAt: p.basedOn.linkedAt ?? null,
        }
      : null,
    checklist: Array.isArray(p.checklist) ? p.checklist : [],
    tracker: Array.isArray(p.tracker)
      ? p.tracker.map((r) => ({ venue: r?.venue ?? '', submittedOn: r?.submittedOn ?? '', status: r?.status ?? '' }))
      : [],
    sheet: toSheetView(p.sheetFile),
  };
}
