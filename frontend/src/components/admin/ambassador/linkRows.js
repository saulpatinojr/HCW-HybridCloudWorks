/**
 * Filling a row of a links list from a pick (#1951). No React, so
 * linkRows.test.js pins the rules without a page.
 *
 * A links list is rows of `{ label, url }` (Parts.jsx LinkList): an
 * application's Links are one. Such a row is a link by nature, so a record
 * picked from another Page gives it two things and nothing else:
 *
 *   url    the record's link, the address that would otherwise be pasted
 *   label  the record's title, and only when the row's label is empty
 *
 * Nothing else about the record is kept: no id, no date, no description.
 * The row does not point back at the record; it is the same row the owner
 * would have typed.
 */
import { LINK_RECORD_SOURCE_IDS, recordLink, recordTitle } from '@/lib/recordSources';

/**
 * The Pages a link can be picked from: every record source whose rows can
 * carry a link. A source added to the picker's list later is offered here
 * with no change, unless it says its rows have no link (a stored recording
 * has none), in which case it is left out: nothing in it could be picked.
 */
export const LINK_SOURCES = LINK_RECORD_SOURCE_IDS;

/**
 * The longest label the server keeps for a link; a longer one is cut there
 * (functions/src/lib/ambassador/fields.js cleanLinks). A picked title is cut
 * to this before it is written, so what is on screen is what is saved.
 */
export const LINK_LABEL_MAX = 200;

/**
 * The most links the server keeps for one list; it drops any after these
 * (the same cleanLinks). A pick is refused once the list has this many rows
 * with an address, so a link is never added on screen and then lost on save.
 */
export const LINK_ROWS_MAX = 50;

/** What a record that is already a row says in the picker. */
export const ALREADY_ADDED = 'already added';

/**
 * What every other record says once the list is full. Worded to read after
 * a count as well, because the picker's status line counts each reason
 * ("3 cannot be picked (list is full)").
 */
export const LIST_FULL = 'cannot be picked (list is full)';

const text = (value) => String(value ?? '').trim();

/** Whether a row of the list already has exactly this address. */
export function hasLink(rows, url) {
  return Boolean(url) && (rows || []).some((row) => text(row?.url) === url);
}

/** Whether the list already has as many rows with an address as the server keeps. */
export function linksFull(rows) {
  return (rows || []).filter((row) => text(row?.url)).length >= LINK_ROWS_MAX;
}

/**
 * The picker's rule for a links list: a record whose link is already a row
 * cannot be picked again, and nothing can be picked into a full list. It
 * answers the words the picker shows, or ''.
 */
export const pickedLinkBlocker = (rows) => {
  const full = linksFull(rows);
  return (record) => {
    if (hasLink(rows, recordLink(record))) return ALREADY_ADDED;
    return full ? LIST_FULL : '';
  };
};

/** A record's title as a link's label: its own words, cut to what the server keeps. */
const labelFor = (record) => recordTitle(record).slice(0, LINK_LABEL_MAX).trimEnd();

/**
 * The list after a record is picked.
 *
 * The link goes into the first row that has no address yet, which is the
 * row "Add" has just put there; with no such row, a new one is added at the
 * end. A label already typed on that row is kept; an empty one takes the
 * record's title. A record with no name of its own leaves the label empty
 * (the server then shows the address as the label).
 *
 * A record with no usable link changes nothing, and neither does any record
 * when the list is full.
 */
export function rowsWithPickedLink(rows, record) {
  const list = rows || [];
  const url = recordLink(record);
  if (!url || linksFull(list)) return list;
  const at = list.findIndex((row) => !text(row?.url));
  if (at === -1) return [...list, { label: labelFor(record), url }];
  return list.map((row, index) =>
    index === at ? { ...row, url, label: text(row.label) ? row.label : labelFor(record) } : row
  );
}
