/** tableSort.js: what a press on a column's name does, and the order it gives. */
import { describe, expect, it } from 'vitest';
import { nextSort, sortTable } from './tableSort';

const ROWS = [
  { id: 'a', name: 'Item 10', count: 2, day: null },
  { id: 'b', name: 'item 2', count: 10, day: '2027-01-05' },
  { id: 'c', name: 'Another', count: 2, day: '2026-12-31' },
];
const VALUES = { name: (r) => r.name, count: (r) => r.count, day: (r) => r.day };
const ids = (sort) => sortTable(ROWS, sort, VALUES).map((r) => r.id);

describe('nextSort', () => {
  it('goes up, down, then back to the list’s own order, and starts again on another column', () => {
    const up = nextSort(null, 'name');
    expect(up).toEqual({ id: 'name', dir: 'asc' });
    const down = nextSort(up, 'name');
    expect(down).toEqual({ id: 'name', dir: 'desc' });
    expect(nextSort(down, 'name')).toBeNull();
    expect(nextSort(down, 'count')).toEqual({ id: 'count', dir: 'asc' });
  });
});

describe('sortTable', () => {
  it('keeps the order it was given with no sort, or one it does not know', () => {
    expect(ids(null)).toEqual(['a', 'b', 'c']);
    expect(ids({ id: 'gone', dir: 'asc' })).toEqual(['a', 'b', 'c']);
  });

  it('sorts words by letter and by number, whatever their capitals', () => {
    expect(ids({ id: 'name', dir: 'asc' })).toEqual(['c', 'b', 'a']);
    expect(ids({ id: 'name', dir: 'desc' })).toEqual(['a', 'b', 'c']);
  });

  it('sorts numbers as numbers and keeps equal rows in place, both ways', () => {
    expect(ids({ id: 'count', dir: 'asc' })).toEqual(['a', 'c', 'b']);
    expect(ids({ id: 'count', dir: 'desc' })).toEqual(['b', 'a', 'c']);
  });

  it('puts a row with no value last, both ways, and leaves the rows it was given alone', () => {
    expect(ids({ id: 'day', dir: 'asc' })).toEqual(['c', 'b', 'a']);
    expect(ids({ id: 'day', dir: 'desc' })).toEqual(['b', 'c', 'a']);
    expect(ROWS.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});
