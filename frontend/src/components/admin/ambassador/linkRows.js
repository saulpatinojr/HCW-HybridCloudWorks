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
import { RECORD_SOURCES, recordLink, recordTitle } from '@/lib/recordSources';

/**
 * The Pages a link can be picked from: every record source the picker has.
 * A source added to that list later is offered here with no change.
 */
export const LINK_SOURCES = Object.freeze(RECORD_SOURCES.map((source) => source.id));

/**
 * The longest label the server keeps for a link; a longer one is cut there
 * (functions/src/lib/ambassador/fields.js cleanLinks). A picked title is cut
 * to this before it is written, so what is on screen is what is saved.
 */
export const LINK_LABEL_MAX = 200;

/** What a record that is already a row says in the picker. */
export const ALREADY_ADDED = 'already added';

const text = (value) => String(value ?? '').trim();

/** Whether a row of the list already has exactly this address. */
export function hasLink(rows, url) {
  return Boolean(url) && (rows || []).some((row) => text(row?.url) === url);
}

/**
 * The picker's rule for a links list: a record whose link is already a row
 * cannot be picked again. It answers the words the picker shows, or ''.
 */
export const pickedLinkBlocker = (rows) => (record) =>
  hasLink(rows, recordLink(record)) ? ALREADY_ADDED : '';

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
 * A record with no usable link changes nothing.
 */
export function rowsWithPickedLink(rows, record) {
  const list = rows || [];
  const url = recordLink(record);
  if (!url) return list;
  const at = list.findIndex((row) => !text(row?.url));
  if (at === -1) return [...list, { label: labelFor(record), url }];
  return list.map((row, index) =>
    index === at ? { ...row, url, label: text(row.label) ? row.label : labelFor(record) } : row
  );
}
