/**
 * The two halves of "which records one Page can offer to another" (#1951):
 * the server's list (functions/src/lib/record-sources/sources.js), which
 * decides what may be listed and by whom, and this build's copy, which the
 * picker shows. A source added to one and not the other fails here, as does
 * one whose Page has no nav entry or whose limits differ.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  RECORD_LIMIT_DEFAULT as SERVER_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX as SERVER_LIMIT_MAX,
  RECORD_QUERY_MAX_CHARS as SERVER_QUERY_MAX_CHARS,
  RECORD_SOURCES as SERVER_SOURCES,
} from '../../../functions/src/lib/record-sources/sources.js';
// The server's readers, for the name each gives a record that has none.
// This file is on the frontend row's list in .github/workflows/ci.yml.
import { IMPORT_READERS } from '../../../functions/src/lib/ambassador/import-readers.js';
import { navItemById } from '@/config/adminNav';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const {
  RECORD_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX,
  RECORD_QUERY_MAX_CHARS,
  RECORD_SOURCES,
  loadRecords,
  recordLink,
  recordSourceById,
  recordTitle,
} = await import('./recordSources');

describe('the record sources', () => {
  it('are the same list on the server and here: id, Page and label, in the same order', () => {
    const server = SERVER_SOURCES.map(({ id, page, label }) => ({ id, page, label }));
    expect(RECORD_SOURCES.map(({ id, page, label }) => ({ id, page, label }))).toEqual(server);
  });

  it('carry nothing here that the server’s list does not have', () => {
    for (const source of RECORD_SOURCES) {
      expect(Object.keys(source).sort(), source.id).toEqual(['id', 'label', 'page']);
    }
  });

  it('each belong to a Page in the nav registry, and have a label of three words at most', () => {
    for (const source of RECORD_SOURCES) {
      expect(navItemById(source.page), source.id).not.toBeNull();
      expect(source.label.trim().split(/\s+/).length, source.label).toBeLessThanOrEqual(3);
    }
  });

  it('share the server’s limits', () => {
    expect(RECORD_QUERY_MAX_CHARS).toBe(SERVER_QUERY_MAX_CHARS);
    expect(RECORD_LIMIT_DEFAULT).toBe(SERVER_LIMIT_DEFAULT);
    expect(RECORD_LIMIT_MAX).toBe(SERVER_LIMIT_MAX);
  });

  it('are found by id, and nothing else is', () => {
    expect(recordSourceById('content')).toMatchObject({ page: 'live-pages', label: 'Live pieces' });
    expect(recordSourceById('labs')).toBeNull();
    expect(recordSourceById(undefined)).toBeNull();
  });
});

describe('recordLink, the link a link field can take from a row', () => {
  it('is the row’s address when it starts with http:// or https://, without the spaces around it', () => {
    expect(recordLink({ url: 'https://example.com/a-piece' })).toBe('https://example.com/a-piece');
    expect(recordLink({ url: '  http://example.com/a-piece ' })).toBe('http://example.com/a-piece');
    expect(recordLink({ url: 'HTTPS://example.com/A' })).toBe('HTTPS://example.com/A');
  });

  it('is empty for a row with no link, and for anything that is not a whole web address', () => {
    for (const url of [
      null,
      undefined,
      '',
      '   ',
      '/blog/a-piece',
      'example.com/a-piece',
      'javascript:alert(1)',
      'mailto:someone@example.com',
      'https://example.com/a piece',
      'https://',
      42,
      { href: 'https://example.com' },
    ]) {
      expect(recordLink({ url }), String(url)).toBe('');
    }
    expect(recordLink(null)).toBe('');
    expect(recordLink(undefined)).toBe('');
  });
});

describe('recordTitle, a row’s title as words a form could show', () => {
  it('is the title, without the spaces around it', () => {
    expect(recordTitle({ id: 'piece-1', title: ' Example Piece ' })).toBe('Example Piece');
  });

  it('is empty for the name the server gives a record that has none, in every source', () => {
    // The server's own readers, given a record with an id and nothing else.
    for (const [source, reader] of Object.entries(IMPORT_READERS)) {
      const { title } = reader.toEvidence({ id: 'record-1' });
      expect(title, source).toMatch(/ record-1$/);
      expect(recordTitle({ id: 'record-1', title }), source).toBe('');
    }
  });

  it('keeps a real title that only starts like one of those names', () => {
    expect(recordTitle({ id: 'piece-1', title: 'Article 42' })).toBe('Article 42');
    expect(recordTitle({ id: 'piece-1', title: 'Certification paths compared' })).toBe(
      'Certification paths compared'
    );
    expect(recordTitle({ id: 'piece-1', title: 'Article piece-1, revisited' })).toBe(
      'Article piece-1, revisited'
    );
  });

  it('is empty for a row with no title, and never anything but text', () => {
    for (const row of [null, undefined, {}, { title: null }, { title: 42 }, { title: '   ' }]) {
      expect(recordTitle(row)).toBe('');
    }
  });
});

describe('loadRecords', () => {
  beforeEach(() => {
    getJSON.mockReset();
  });

  it('asks the route for the source, leaving empty options off the address', async () => {
    getJSON.mockResolvedValue({ success: true, rows: [], total: 0, technologies: [] });
    await loadRecords('speaking');
    expect(getJSON).toHaveBeenCalledWith('cms/records/speaking');
    await loadRecords('speaking', { q: '   ', technology: '', limit: undefined });
    expect(getJSON).toHaveBeenLastCalledWith('cms/records/speaking');
  });

  it('sends the search text, the technology and the limit, encoded', async () => {
    getJSON.mockResolvedValue({ success: true, rows: [], total: 0, technologies: [] });
    await loadRecords('content', { q: ' cost & tags ', technology: 'Example Cloud', limit: 200 });
    expect(getJSON).toHaveBeenCalledWith(
      'cms/records/content?q=cost+%26+tags&technology=Example+Cloud&limit=200'
    );
  });

  it('answers the rows, how many matched and the technologies on offer', async () => {
    const rows = [
      { id: 'event-101', title: 'Example Talk', date: '2026-08-14', url: null, technology: '' },
    ];
    getJSON.mockResolvedValue({ success: true, rows, total: 7, technologies: ['Example Cloud'] });
    expect(await loadRecords('speaking')).toEqual({
      rows,
      total: 7,
      technologies: ['Example Cloud'],
    });
  });

  it('answers empty lists for an answer with none, and counts the rows when no total is given', async () => {
    getJSON.mockResolvedValue({ success: true });
    expect(await loadRecords('speaking')).toEqual({ rows: [], total: 0, technologies: [] });
    getJSON.mockResolvedValue({ rows: [{ id: 'a' }, { id: 'b' }] });
    expect((await loadRecords('speaking')).total).toBe(2);
  });

  it('lets a failed read reach the caller, which shows it', async () => {
    getJSON.mockRejectedValue(new Error('boom'));
    await expect(loadRecords('speaking')).rejects.toThrow('boom');
  });
});
