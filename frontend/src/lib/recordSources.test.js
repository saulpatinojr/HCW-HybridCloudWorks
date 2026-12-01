/**
 * The two halves of "which records one Page can offer to another" (#1951):
 * the server's list (functions/src/lib/record-sources/sources.js), which
 * decides what may be listed and by whom, and this build's copy, which the
 * picker shows. A source added to one and not the other fails here, as does
 * one whose Page has no nav entry, whose limits differ, or whose extra
 * fields (#1984) are not the ones the server lists. The one exception is
 * named below: a server source this build does not offer yet.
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
  recordField,
  recordLink,
  recordSourceById,
  recordTitle,
} = await import('./recordSources');

/**
 * Server sources this build does not offer yet, each with the reason.
 *
 * `recordings` (#1984): the server lists the stored recordings that have a
 * transcript, for the interview form. The form's picker is a later, website
 * change. Until then the source stays off the browser's list, because a
 * links list offers every source on it
 * (components/admin/ambassador/linkRows.js LINK_SOURCES) and a recording has
 * no link, and because the server that is live when this build goes out
 * does not know the source yet. That change adds it to the list and takes
 * the name off here.
 */
const NOT_OFFERED_YET = ['recordings'];

/** The server's sources this build offers: all of them but the ones named above. */
const OFFERED_SERVER_SOURCES = SERVER_SOURCES.filter(
  (source) => !NOT_OFFERED_YET.includes(source.id)
);

describe('the record sources', () => {
  it('are the same list on the server and here: id, Page and label, in the same order', () => {
    const server = OFFERED_SERVER_SOURCES.map(({ id, page, label }) => ({ id, page, label }));
    expect(RECORD_SOURCES.map(({ id, page, label }) => ({ id, page, label }))).toEqual(server);
  });

  it('leave out only the server sources named as not offered yet, and each of those is a real one', () => {
    const here = RECORD_SOURCES.map((source) => source.id);
    const missing = SERVER_SOURCES.map((source) => source.id).filter((id) => !here.includes(id));
    expect(missing).toEqual(NOT_OFFERED_YET);
    // Not offered means not found either: nothing in this build can ask for it.
    for (const id of NOT_OFFERED_YET) expect(recordSourceById(id), id).toBeNull();
  });

  it('name the same extra fields for each source as the server does', () => {
    const server = Object.fromEntries(
      OFFERED_SERVER_SOURCES.map(({ id, fields }) => [id, [...fields]])
    );
    const here = Object.fromEntries(RECORD_SOURCES.map(({ id, fields }) => [id, [...fields]]));
    expect(here).toEqual(server);
    for (const source of RECORD_SOURCES)
      expect(Object.isFrozen(source.fields), source.id).toBe(true);
    // The ones a form can ask for today.
    expect(recordSourceById('content').fields).toEqual(['summary']);
    expect(recordSourceById('certifications').fields).toEqual(['examCode', 'studyGuideUrl']);
  });

  it('carry nothing here that the server’s list does not have', () => {
    for (const source of RECORD_SOURCES) {
      expect(Object.keys(source).sort(), source.id).toEqual(['fields', 'id', 'label', 'page']);
    }
    for (const source of SERVER_SOURCES) {
      for (const key of Object.keys(RECORD_SOURCES[0]))
        expect(source, source.id).toHaveProperty(key);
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

describe('recordField, an extra field of a row', () => {
  it('is the field’s text, without the spaces around it', () => {
    expect(recordField({ id: 'piece-1', summary: ' An example summary. ' }, 'summary')).toBe(
      'An example summary.'
    );
    expect(recordField({ id: 'cert-1', examCode: 'EX-100' }, 'examCode')).toBe('EX-100');
    expect(
      recordField(
        { id: 'cert-1', studyGuideUrl: ' https://example.com/study-guide ' },
        'studyGuideUrl'
      )
    ).toBe('https://example.com/study-guide');
  });

  it('is empty for a row from a server that does not send the field yet', () => {
    // A row exactly as the route answered it before extra fields existed.
    const older = {
      id: 'piece-1',
      title: 'Example Piece',
      date: '2026-11-01',
      url: null,
      technology: '',
    };
    expect(recordField(older, 'summary')).toBe('');
    expect(recordField(older, 'examCode')).toBe('');
    // The same for a server that knows the exam code and not yet the study guide link.
    expect(recordField({ ...older, examCode: 'EX-100' }, 'studyGuideUrl')).toBe('');
  });

  it('is empty for no row, for a field that is not text, and for a name every object has', () => {
    for (const row of [
      null,
      undefined,
      {},
      { summary: null },
      { summary: 42 },
      { summary: ['x'] },
    ]) {
      expect(recordField(row, 'summary'), JSON.stringify(row)).toBe('');
    }
    expect(recordField({ id: 'piece-1' }, 'constructor')).toBe('');
    expect(recordField({ id: 'piece-1' }, 'toString')).toBe('');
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

  it('asks for extra fields by name, and for none unless a form names some', async () => {
    getJSON.mockResolvedValue({ success: true, rows: [], total: 0, technologies: [] });
    await loadRecords('content', { fields: ['summary'] });
    expect(getJSON).toHaveBeenLastCalledWith('cms/records/content?fields=summary');
    await loadRecords('content', { q: 'tags', fields: ['summary', 'examCode'] });
    expect(getJSON).toHaveBeenLastCalledWith(
      'cms/records/content?q=tags&fields=summary%2CexamCode'
    );
    await loadRecords('certifications', { fields: ['examCode', 'studyGuideUrl'] });
    expect(getJSON).toHaveBeenLastCalledWith(
      'cms/records/certifications?fields=examCode%2CstudyGuideUrl'
    );
    // Nothing named: the address is the one every build before this one sent.
    for (const fields of [undefined, null, [], [''], 'summary']) {
      await loadRecords('content', { fields });
      expect(getJSON, JSON.stringify(fields)).toHaveBeenLastCalledWith('cms/records/content');
    }
  });

  it('answers rows as they came, with or without the field asked for', async () => {
    // A server that knows the field, then one from before it.
    const withField = [{ id: 'piece-1', title: 'Example Piece', summary: 'An example summary.' }];
    const without = [{ id: 'piece-1', title: 'Example Piece' }];
    getJSON.mockResolvedValue({ success: true, rows: withField, total: 1, technologies: [] });
    const newer = await loadRecords('content', { fields: ['summary'] });
    expect(recordField(newer.rows[0], 'summary')).toBe('An example summary.');
    getJSON.mockResolvedValue({ success: true, rows: without, total: 1, technologies: [] });
    const older = await loadRecords('content', { fields: ['summary'] });
    expect(older.rows).toEqual(without);
    expect(recordField(older.rows[0], 'summary')).toBe('');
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
