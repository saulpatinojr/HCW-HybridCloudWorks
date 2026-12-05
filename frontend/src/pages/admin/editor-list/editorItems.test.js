/**
 * The Archive board's sort, in each direction, for each sort (#2064).
 *
 * Two faults are held off here. The dates were turned round, so "desc" (the
 * arrow pointing down, where the board starts) listed the oldest page first.
 * And "Archived Date" sorted on the later of the archived and updated dates,
 * so a page edited after it was archived moved under a date its row did not
 * show. The rows below are made up so that each fault changes the order.
 */
import { describe, expect, it } from 'vitest';
import { filterAndSortArchivedItems } from './editorItems';

const day = (n) => `2026-11-${String(n).padStart(2, '0')}T09:00:00.000Z`;

/** Four made-up archived pages, deliberately not in any sorted order. */
const ROWS = [
  // Archived on the 5th and not touched since.
  {
    id: 'c',
    title: 'c',
    archivedAt: day(5),
    updatedAt: day(5),
    blogPublishedAt: day(3),
    'Cloud Provider': 'GCP',
  },
  // Archived on the 12th and not touched since.
  {
    id: 'a',
    title: 'a',
    archivedAt: day(12),
    updatedAt: day(12),
    blogPublishedAt: day(2),
    'Cloud Provider': 'Azure',
  },
  // No archived date at all (archived before the date was kept): its updated
  // date, the 1st, stands in.
  {
    id: 'd',
    title: 'd',
    updatedAt: day(1),
    blogPublishedAt: day(1),
    'Cloud Provider': 'Terraform',
  },
  // Archived on the 9th, then edited on the 25th. It belongs between the
  // 12th and the 5th; sorting on the later date put it ahead of the 12th.
  {
    id: 'b',
    title: 'b',
    archivedAt: day(9),
    updatedAt: day(25),
    blogPublishedAt: day(4),
    'Cloud Provider': 'AWS',
  },
];

/** The ids, top to bottom, for one sort and direction, with no filter or search. */
const order = (field, dir) =>
  filterAndSortArchivedItems(ROWS, 'All', '', field, dir).map((row) => row.id);

describe('the Archive board’s sort', () => {
  it.each([
    // Archived Date: the archived date, or the updated date when there is none.
    ['archivedAt', 'desc', ['a', 'b', 'c', 'd'], 'newest first'],
    ['archivedAt', 'asc', ['d', 'c', 'b', 'a'], 'oldest first'],
    // Published Date.
    ['publishedAt', 'desc', ['b', 'c', 'a', 'd'], 'newest first'],
    ['publishedAt', 'asc', ['d', 'a', 'c', 'b'], 'oldest first'],
    // Technology: by name.
    ['provider', 'desc', ['d', 'c', 'a', 'b'], 'Z to A'],
    ['provider', 'asc', ['b', 'a', 'c', 'd'], 'A to Z'],
  ])('%s, %s, lists the rows %j (%s)', (field, dir, expected) => {
    expect(order(field, dir)).toEqual(expected);
  });

  it('sorts Archived Date on the archived date, not on a later edit', () => {
    // Row b was edited on the 25th, after every archived date here. It stays
    // behind row a, which was archived three days after it.
    const ids = order('archivedAt', 'desc');
    expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('b'));
  });

  it('uses the updated date for a page that has no archived date', () => {
    const rows = [
      { id: 'old', title: 'old', updatedAt: day(2) },
      { id: 'undated', title: 'undated', updatedAt: day(20) },
      { id: 'mid', title: 'mid', archivedAt: day(10), updatedAt: day(10) },
    ];
    const ids = filterAndSortArchivedItems(rows, 'All', '', 'archivedAt', 'desc').map(
      (row) => row.id
    );
    expect(ids).toEqual(['undated', 'mid', 'old']);
  });

  it('leaves the rows as they came for a sort it does not know', () => {
    expect(order('nothing', 'desc')).toEqual(['c', 'a', 'd', 'b']);
  });

  it('offers no sort on the updated date, which no button on the board names', () => {
    // It was kept with no button to choose it (#2064); it now sorts nothing.
    expect(order('updatedAt', 'desc')).toEqual(['c', 'a', 'd', 'b']);
  });
});
