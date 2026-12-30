/**
 * session-catalog/profile-view.js — a stored profile as the page is shown it
 * (#2451): the whole profile on an entry, and its short part on a list row.
 * Pure: no I/O and no logging. The sheet's place in storage (`blobPath`) is
 * never in either. What a profile is: ./profile.js.
 */
import { TRACKER_STATUSES } from './lists.js';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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

/**
 * The profile's part of a list row (#2451): the year and the tracker counted
 * by status, under one `profile` key that an entry with no profile does not
 * have. Read from the list query's columns (hasProfile, yearCreated,
 * trackerStatuses), or from a whole stored entry.
 */
export function profileSummary(doc) {
  const has = doc.hasProfile ?? Boolean(doc.profile);
  if (!has) return {};
  const year = doc.yearCreated ?? doc.profile?.yearCreated;
  const statuses = doc.trackerStatuses ?? (Array.isArray(doc.profile?.tracker) ? doc.profile.tracker.map((r) => r?.status) : []);
  return {
    profile: {
      yearCreated: Number.isInteger(year) ? year : null,
      tracker: countStatuses(statuses),
    },
  };
}
