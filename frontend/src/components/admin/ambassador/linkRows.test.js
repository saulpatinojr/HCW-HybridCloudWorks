/**
 * Filling a row of a links list from a pick (#1951). What must hold: the
 * record's link goes into the first row that has no address, or a new row;
 * the record's title becomes the label only when the label is empty; a
 * record already in the list cannot be picked again; nothing can be picked
 * into a list that already has as many links as the server keeps; nothing
 * else about the record is ever written into a row; and a kind of record
 * that has no link is not offered at all.
 */
import { describe, expect, it } from 'vitest';
import { LINK_RECORD_SOURCE_IDS, RECORD_SOURCES } from '@/lib/recordSources';
import {
  ALREADY_ADDED,
  LINK_LABEL_MAX,
  LINK_ROWS_MAX,
  LINK_SOURCES,
  LIST_FULL,
  hasLink,
  linksFull,
  pickedLinkBlocker,
  rowsWithPickedLink,
} from './linkRows';

const PIECE = {
  id: 'piece-1',
  title: 'Example Piece',
  date: '2026-08-14',
  url: 'https://example.com/example-piece',
  technology: 'Example Cloud',
};
const PORTFOLIO = { label: 'Example Portfolio', url: 'https://example.com/portfolio' };

describe('LINK_SOURCES', () => {
  it('is the record sources a link field is offered, in the list’s order', () => {
    // The shared list: every source whose rows can carry a link, but for
    // the ones lib/recordSources.js holds back from link fields by name.
    expect(LINK_SOURCES).toEqual(LINK_RECORD_SOURCE_IDS);
    for (const id of LINK_SOURCES) {
      expect(RECORD_SOURCES.find((source) => source.id === id).hasLink, id).toBe(true);
    }
    expect(LINK_SOURCES).toEqual(['speaking', 'certifications', 'content']);
  });

  it('leaves out stored recordings, which the picker lists but which have no link to give', () => {
    expect(RECORD_SOURCES.map((source) => source.id)).toContain('recordings');
    expect(LINK_SOURCES).not.toContain('recordings');
  });
});

describe('rowsWithPickedLink', () => {
  it('adds a row with the record’s link and its title as the label', () => {
    expect(rowsWithPickedLink([PORTFOLIO], PIECE)).toEqual([
      PORTFOLIO,
      { label: 'Example Piece', url: 'https://example.com/example-piece' },
    ]);
  });

  it('writes the link and the label and nothing else of the record', () => {
    const [row] = rowsWithPickedLink([], PIECE);
    expect(Object.keys(row).sort()).toEqual(['label', 'url']);
  });

  it('fills the first row that has no address yet, in place of adding one', () => {
    const rows = [PORTFOLIO, { label: '', url: '' }, { label: '', url: '  ' }];
    expect(rowsWithPickedLink(rows, PIECE)).toEqual([
      PORTFOLIO,
      { label: 'Example Piece', url: 'https://example.com/example-piece' },
      { label: '', url: '  ' },
    ]);
  });

  it('keeps a label already typed on the row it fills', () => {
    const rows = [{ label: 'My own words', url: '' }];
    expect(rowsWithPickedLink(rows, PIECE)).toEqual([
      { label: 'My own words', url: 'https://example.com/example-piece' },
    ]);
  });

  it('counts a label of only spaces as empty', () => {
    expect(rowsWithPickedLink([{ label: '   ', url: '' }], PIECE)[0].label).toBe('Example Piece');
  });

  it('leaves the label empty for a record with no name of its own', () => {
    const untitled = { ...PIECE, title: 'Article piece-1' };
    expect(rowsWithPickedLink([], untitled)).toEqual([
      { label: '', url: 'https://example.com/example-piece' },
    ]);
  });

  it('cuts a very long title to the longest label the server keeps', () => {
    const long = { ...PIECE, title: 'Example '.repeat(60).trim() };
    const [row] = rowsWithPickedLink([], long);
    expect(row.label.length).toBeLessThanOrEqual(LINK_LABEL_MAX);
    expect(row.label.length).toBeGreaterThan(LINK_LABEL_MAX - 10);
    expect(long.title.startsWith(row.label)).toBe(true);
  });

  it('changes nothing for a record with no usable link', () => {
    const rows = [PORTFOLIO];
    expect(rowsWithPickedLink(rows, { ...PIECE, url: null })).toBe(rows);
    expect(rowsWithPickedLink(rows, { ...PIECE, url: '/blog/a-site-path' })).toBe(rows);
  });

  it('does not change the list or the rows it was given', () => {
    const blank = { label: '', url: '' };
    const rows = [PORTFOLIO, blank];
    rowsWithPickedLink(rows, PIECE);
    expect(rows).toEqual([PORTFOLIO, { label: '', url: '' }]);
    expect(blank).toEqual({ label: '', url: '' });
  });

  it('starts a list when there is none', () => {
    expect(rowsWithPickedLink(undefined, PIECE)).toHaveLength(1);
  });
});

describe('a record already in the list', () => {
  const rows = [PORTFOLIO, { label: 'A piece', url: ' https://example.com/example-piece ' }];

  it('is found by its address, whatever spaces were typed around it', () => {
    expect(hasLink(rows, 'https://example.com/example-piece')).toBe(true);
    expect(hasLink(rows, 'https://example.com/another-piece')).toBe(false);
    // Letter for letter: a slash more is another address.
    expect(hasLink(rows, 'https://example.com/example-piece/')).toBe(false);
  });

  it('is never "found" for an empty address, so blank rows do not block a record without a link', () => {
    expect(hasLink([{ label: '', url: '' }], '')).toBe(false);
    expect(hasLink(undefined, 'https://example.com/example-piece')).toBe(false);
  });

  it('says "already added" in the picker, and any other record says nothing', () => {
    const blocker = pickedLinkBlocker(rows);
    expect(blocker(PIECE)).toBe(ALREADY_ADDED);
    expect(blocker({ ...PIECE, url: 'https://example.com/another-piece' })).toBe('');
    expect(blocker({ ...PIECE, url: null })).toBe('');
  });
});

describe('a list that already has as many links as the server keeps', () => {
  const link = (n) => ({ label: `Link ${n}`, url: `https://example.com/link-${n}` });
  const full = Array.from({ length: LINK_ROWS_MAX }, (_, index) => link(index + 1));
  const oneShort = full.slice(1);

  it('is the server’s number of rows with an address; a row without one does not count', () => {
    expect(LINK_ROWS_MAX).toBe(50);
    expect(linksFull(full)).toBe(true);
    expect(linksFull(oneShort)).toBe(false);
    expect(linksFull([...oneShort, { label: 'Not filled in yet', url: ' ' }])).toBe(false);
    expect(linksFull(undefined)).toBe(false);
  });

  it('refuses every record in the picker and says the list is full', () => {
    const blocker = pickedLinkBlocker(full);
    expect(blocker(PIECE)).toBe(LIST_FULL);
    expect(LIST_FULL).toContain('list is full');
    // A record that is already a row still says that, the nearer reason.
    expect(blocker({ ...PIECE, url: 'https://example.com/link-1' })).toBe(ALREADY_ADDED);
  });

  it('offers a record again while there is still room for one more', () => {
    expect(pickedLinkBlocker(oneShort)(PIECE)).toBe('');
    expect(rowsWithPickedLink(oneShort, PIECE)).toHaveLength(LINK_ROWS_MAX);
  });

  it('is left as it is by a pick, even into an empty row after the last link', () => {
    expect(rowsWithPickedLink(full, PIECE)).toBe(full);
    const withBlank = [...full, { label: '', url: '' }];
    expect(rowsWithPickedLink(withBlank, PIECE)).toBe(withBlank);
  });
});
