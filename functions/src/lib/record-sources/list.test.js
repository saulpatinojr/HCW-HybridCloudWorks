/**
 * Searching a record source (list.js), over a store that answers fixed rows.
 * What must hold: the search text and the technology filter are applied on
 * the server; the limit is capped; the technologies offered do not shrink
 * with the search; a piece visitors cannot open is never answered; and a
 * source or an option that is not usable gets a named refusal, not a throw.
 */
import { describe, it, expect, vi } from 'vitest';
import { IMPORT_READERS } from '../ambassador/import-readers.js';
import { INVALID_INPUT, UNKNOWN_SOURCE, listRecords, readRecordRows } from './list.js';
import { RECORD_LIMIT_DEFAULT, RECORD_LIMIT_MAX, RECORD_QUERY_MAX_CHARS } from './sources.js';

/** A store that answers the rows given for each container, and records what it was asked. */
function fakeStore(rowsByContainer = {}) {
  return {
    queryDocs: vi.fn(async (container) => rowsByContainer[container] || []),
  };
}

const CERTIFICATIONS = [
  { id: 'cert-1', name: 'Example Cloud Basics', issueDate: '2026-01-10', issuer: 'Example Cloud' },
  { id: 'cert-2', name: 'Example Cloud Architect', issueDate: '2026-06-01', issuer: 'example cloud' },
  { id: 'cert-3', name: 'Example Tooling', issueDate: '2025-03-05', issuer: 'Another Vendor' },
  { id: 'cert-4', name: 'No issuer on file' },
];

const PIECES = [
  {
    id: 'live-1',
    title: 'Example live piece',
    Live: true,
    contentStatus: 'published',
    publishedAt: '2026-11-01T00:00:00.000Z',
    cloudProvider: 'Example Cloud',
  },
  { id: 'draft-1', title: 'Example draft', Live: false, contentStatus: 'drafting' },
  // Odd data the query could let through: a draft flagged live. The public site hides it.
  { id: 'draft-2', title: 'Example draft flagged live', Live: true, contentStatus: 'drafting' },
  {
    id: 'gone-1',
    title: 'Example removed piece',
    Live: true,
    contentStatus: 'published',
    softDeletedAt: '2026-11-21T00:00:00.000Z',
  },
];

describe('listRecords', () => {
  it('reads the source with its reader’s container and query, and answers rows newest first', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const result = await listRecords(store, 'certifications');
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
    expect(store.queryDocs).toHaveBeenCalledWith(
      'certifications',
      IMPORT_READERS.certifications.listQuery,
      []
    );
    expect(result.ok).toBe(true);
    // Newest first; the one with no date sorts last.
    expect(result.rows.map((row) => row.id)).toEqual(['cert-2', 'cert-1', 'cert-3', 'cert-4']);
    expect(result.total).toBe(4);
    expect(result.rows[0]).toEqual({
      id: 'cert-2',
      title: 'Example Cloud Architect',
      date: '2026-06-01',
      url: null,
      technology: 'example cloud',
    });
  });

  it('searches titles for the text, ignoring capitals', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const result = await listRecords(store, 'certifications', { q: '  ARCHITECT ' });
    expect(result.rows.map((row) => row.id)).toEqual(['cert-2']);
    expect(result.total).toBe(1);
    expect((await listRecords(store, 'certifications', { q: 'no such title' })).rows).toEqual([]);
  });

  it('filters by one technology exactly, ignoring capitals', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const result = await listRecords(store, 'certifications', { technology: 'EXAMPLE CLOUD' });
    expect(result.rows.map((row) => row.id)).toEqual(['cert-2', 'cert-1']);
    // Exact, not "contains": part of a name matches nothing.
    expect((await listRecords(store, 'certifications', { technology: 'Example' })).rows).toEqual([]);
  });

  it('applies the search text and the technology together', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const result = await listRecords(store, 'certifications', {
      q: 'basics',
      technology: 'Example Cloud',
    });
    expect(result.rows.map((row) => row.id)).toEqual(['cert-1']);
  });

  it('lists each technology once, sorted, whatever the search, and never an empty one', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const all = await listRecords(store, 'certifications');
    // Two spellings that differ only in capitals are one entry, spelled as the newest record has it.
    expect(all.technologies).toEqual(['Another Vendor', 'example cloud']);
    const narrowed = await listRecords(store, 'certifications', {
      q: 'tooling',
      technology: 'Another Vendor',
    });
    expect(narrowed.rows).toHaveLength(1);
    expect(narrowed.technologies).toEqual(all.technologies);
  });

  it('answers no technologies for talks, which do not record one yet', async () => {
    const store = fakeStore({
      speakerevents: [{ id: 'event-101', eventName: 'Example Talk', date: '2026-08-14', topic: 'x' }],
    });
    const result = await listRecords(store, 'speaking');
    expect(result.rows).toHaveLength(1);
    expect(result.technologies).toEqual([]);
  });

  it('answers the default number of rows, the number asked for, and never more than the most allowed', async () => {
    const many = Array.from({ length: RECORD_LIMIT_MAX + 25 }, (_, index) => ({
      id: `cert-${index}`,
      name: `Example ${index}`,
    }));
    const store = fakeStore({ certifications: many });
    const byDefault = await listRecords(store, 'certifications');
    expect(byDefault.rows).toHaveLength(RECORD_LIMIT_DEFAULT);
    // `total` is how many matched, so a picker can say that some are not shown.
    expect(byDefault.total).toBe(many.length);
    expect((await listRecords(store, 'certifications', { limit: 3 })).rows).toHaveLength(3);
    expect((await listRecords(store, 'certifications', { limit: '7' })).rows).toHaveLength(7);
    expect((await listRecords(store, 'certifications', { limit: 100000 })).rows).toHaveLength(
      RECORD_LIMIT_MAX
    );
  });

  it('never answers a piece visitors cannot open, even when the store returns one', async () => {
    const store = fakeStore({ content: PIECES });
    const result = await listRecords(store, 'content');
    expect(result.rows.map((row) => row.id)).toEqual(['live-1']);
    expect(result.total).toBe(1);
    expect(result.technologies).toEqual(['Example Cloud']);
    // Searching for a hidden piece by its title finds nothing either.
    expect((await listRecords(store, 'content', { q: 'draft' })).rows).toEqual([]);
  });

  it('names an unknown source without reading the store', async () => {
    const store = fakeStore();
    for (const id of ['labs', '', 'constructor', '__proto__', undefined, null]) {
      expect(await listRecords(store, id), String(id)).toEqual({ ok: false, reason: UNKNOWN_SOURCE });
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('refuses search text or a technology that is too long or not text, without reading the store', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const tooLong = 'x'.repeat(RECORD_QUERY_MAX_CHARS + 1);
    for (const options of [{ q: tooLong }, { technology: tooLong }, { q: 42 }, { technology: ['a'] }]) {
      const result = await listRecords(store, 'certifications', options);
      expect(result.ok, JSON.stringify(options)).toBe(false);
      expect(result.reason).toBe(INVALID_INPUT);
      expect(result.error).toMatch(/^(q|technology) must be /);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
    // Exactly the longest allowed is fine.
    const atLimit = await listRecords(store, 'certifications', {
      q: 'x'.repeat(RECORD_QUERY_MAX_CHARS),
    });
    expect(atLimit.ok).toBe(true);
  });

  it('refuses a limit that is not a whole number of 1 or more', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    for (const limit of [0, -1, 2.5, 'ten', '1e2x', NaN]) {
      const result = await listRecords(store, 'certifications', { limit });
      expect(result, String(limit)).toEqual({
        ok: false,
        reason: INVALID_INPUT,
        error: 'limit must be a whole number, 1 or more',
      });
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });

  it('treats an empty option as not given', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS });
    const result = await listRecords(store, 'certifications', { q: '', technology: '  ', limit: '' });
    expect(result.rows).toHaveLength(4);
  });
});

describe('readRecordRows', () => {
  it('answers every row a source may offer, with no search and no limit, or null for an unknown source', async () => {
    const many = Array.from({ length: RECORD_LIMIT_MAX + 5 }, (_, index) => ({
      id: `cert-${index}`,
      name: `Example ${index}`,
    }));
    const store = fakeStore({ certifications: many, content: PIECES });
    expect(await readRecordRows(store, 'certifications')).toHaveLength(many.length);
    expect((await readRecordRows(store, 'content')).map((row) => row.id)).toEqual(['live-1']);
    expect(await readRecordRows(store, 'labs')).toBeNull();
  });
});
