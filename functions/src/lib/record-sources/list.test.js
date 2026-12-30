/**
 * Searching a record source (list.js), over a store that answers fixed rows.
 * What must hold: the search text and the technology filter are applied on
 * the server; the limit is capped; the technologies offered do not shrink
 * with the search; a piece visitors cannot open is never answered; a
 * source or an option that is not usable gets a named refusal, not a throw;
 * and a row carries an extra field (#1984) only for a caller that asks for
 * one its source has.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  IMPORT_READERS,
  LIVE_CONTENT_QUERY,
  LIVE_CONTENT_QUERY_WITH_SUMMARY,
} from '../ambassador/import-readers.js';
import {
  INVALID_INPUT,
  UNKNOWN_SOURCE,
  createRecordLister,
  listRecords,
  readRecordRows,
} from './list.js';
import { buildRecordReaders } from './readers.js';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX,
  RECORD_QUERY_MAX_CHARS,
  RECORD_SOURCE_IDS,
  recordSourceById,
} from './sources.js';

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

  it('answers no technologies for talks that have chosen none, whatever their topic says', async () => {
    const store = fakeStore({
      speakerevents: [{ id: 'event-101', eventName: 'Example Talk', date: '2026-08-14', topic: 'x' }],
    });
    const result = await listRecords(store, 'speaking');
    expect(result.rows).toHaveLength(1);
    expect(result.technologies).toEqual([]);
    // And a filter finds no such talk: nothing is guessed from the topic.
    expect((await listRecords(store, 'speaking', { technology: 'x' })).rows).toEqual([]);
  });

  describe('talks, which may name several technologies', () => {
    const TALKS = [
      {
        id: 'event-201',
        eventName: 'Example Talk',
        date: '2026-08-14',
        technologies: ['Azure', 'Terraform'],
      },
      { id: 'event-202', eventName: 'Another Example Talk', date: '2026-09-01', technologies: ['Azure'] },
      { id: 'event-203', eventName: 'Example Talk With None', date: '2026-07-01', technologies: [] },
      { id: 'event-204', eventName: 'Example Older Talk', date: '2025-05-05', topic: 'Example Topic' },
    ];

    it('finds a talk under each technology it names', async () => {
      const store = fakeStore({ speakerevents: TALKS });
      const azure = await listRecords(store, 'speaking', { technology: 'Azure' });
      expect(azure.rows.map((row) => row.id)).toEqual(['event-202', 'event-201']);
      expect(azure.total).toBe(2);
      const terraform = await listRecords(store, 'speaking', { technology: 'Terraform' });
      expect(terraform.rows.map((row) => row.id)).toEqual(['event-201']);
      // The row says all it names, whichever one it was found under.
      expect(terraform.rows[0]).toMatchObject({ technology: 'Azure', technologies: ['Azure', 'Terraform'] });
    });

    it('filters exactly and ignores capitals, as it does for the other sources', async () => {
      const store = fakeStore({ speakerevents: TALKS });
      expect((await listRecords(store, 'speaking', { technology: 'azure' })).total).toBe(2);
      expect((await listRecords(store, 'speaking', { technology: 'Terra' })).rows).toEqual([]);
      expect((await listRecords(store, 'speaking', { technology: 'Docker' })).rows).toEqual([]);
    });

    it('offers every technology the talks name, once each, whatever the search', async () => {
      const store = fakeStore({ speakerevents: TALKS });
      const all = await listRecords(store, 'speaking');
      expect(all.rows).toHaveLength(4);
      expect(all.technologies).toEqual(['Azure', 'Terraform']);
      const narrowed = await listRecords(store, 'speaking', { q: 'another', technology: 'Azure' });
      expect(narrowed.rows.map((row) => row.id)).toEqual(['event-202']);
      expect(narrowed.technologies).toEqual(all.technologies);
    });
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
    for (const id of ['workshops', '', 'constructor', '__proto__', undefined, null]) {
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

describe('extra fields, for a caller that asks (#1984)', () => {
  const CERTS = [
    { id: 'cert-1', name: 'Example Cloud Basics', issueDate: '2026-01-10', issuer: 'Example Cloud', code: 'EX-100' },
    { id: 'cert-2', name: 'Example Cloud Architect', issueDate: '2026-06-01', issuer: 'Example Cloud', code: 'EX-300' },
    { id: 'cert-3', name: 'Example Tooling', issueDate: '2025-03-05', issuer: 'Another Vendor' },
  ];
  const LIVE = { Live: true, contentStatus: 'published' };
  const LIVE_PIECES = [
    {
      ...LIVE,
      id: 'live-1',
      title: 'Example live piece',
      publishedAt: '2026-11-01T00:00:00.000Z',
      Summary: 'How tagging keeps a bill readable.',
    },
    {
      ...LIVE,
      id: 'live-2',
      title: 'Another live piece',
      publishedAt: '2026-10-01T00:00:00.000Z',
      summary: 'Notes on naming resources.',
    },
    { ...LIVE, id: 'live-3', title: 'A piece about tagging', publishedAt: '2026-09-01T00:00:00.000Z' },
    { id: 'draft-1', title: 'Example draft', Live: false, contentStatus: 'drafting', Summary: 'A draft about tagging.' },
  ];

  it('answers the same rows as ever to a caller that asks for none', async () => {
    const store = fakeStore({ content: LIVE_PIECES, certifications: CERTS });
    for (const source of ['content', 'certifications']) {
      const plain = await listRecords(store, source);
      for (const row of plain.rows) {
        expect(Object.keys(row), row.id).toEqual(['id', 'title', 'date', 'url', 'technology']);
      }
      // An empty `fields` is the same as none.
      for (const fields of ['', '   ', ',', ' , ,']) {
        expect(await listRecords(store, source, { fields }), JSON.stringify(fields)).toEqual(plain);
      }
    }
  });

  it('adds a live piece’s summary after the row’s own fields, as text, empty when the piece has none', async () => {
    const store = fakeStore({ content: LIVE_PIECES });
    const result = await listRecords(store, 'content', { fields: 'summary' });
    expect(result.rows).toEqual([
      {
        id: 'live-1',
        title: 'Example live piece',
        date: '2026-11-01',
        url: null,
        technology: '',
        summary: 'How tagging keeps a bill readable.',
      },
      {
        id: 'live-2',
        title: 'Another live piece',
        date: '2026-10-01',
        url: null,
        technology: '',
        summary: 'Notes on naming resources.',
      },
      { id: 'live-3', title: 'A piece about tagging', date: '2026-09-01', url: null, technology: '', summary: '' },
    ]);
    expect(Object.keys(result.rows[0])).toEqual(['id', 'title', 'date', 'url', 'technology', 'summary']);
    // One read of the store, the same one as without the field.
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
  });

  it('adds a certification’s exam code', async () => {
    const store = fakeStore({ certifications: CERTS });
    const result = await listRecords(store, 'certifications', { fields: 'examCode' });
    expect(result.rows.map((row) => [row.id, row.examCode])).toEqual([
      ['cert-2', 'EX-300'],
      ['cert-1', 'EX-100'],
      ['cert-3', ''],
    ]);
    // The row's own link is still the verify link, or null: the field changes nothing else.
    expect(result.rows[0]).toEqual({
      id: 'cert-2',
      title: 'Example Cloud Architect',
      date: '2026-06-01',
      url: null,
      technology: 'Example Cloud',
      examCode: 'EX-300',
    });
  });

  it('passes over a name the source does not have, and answers the rows as if it was not asked', async () => {
    const store = fakeStore({ content: LIVE_PIECES, certifications: CERTS, speakerevents: [] });
    const plainCerts = await listRecords(store, 'certifications');
    // Another source's field, a stored field that is not on offer, and names every object has.
    for (const fields of ['summary', 'learnUrl', 'constructor,__proto__,toString,hasOwnProperty', 'id,title,url']) {
      expect(await listRecords(store, 'certifications', { fields }), fields).toEqual(plainCerts);
    }
    expect(await listRecords(store, 'content', { fields: 'examCode' })).toEqual(await listRecords(store, 'content'));
    expect((await listRecords(store, 'speaking', { fields: 'summary,examCode' })).rows).toEqual([]);
    // A known name beside an unknown one is still answered.
    const mixed = await listRecords(store, 'certifications', { fields: 'learnUrl, examCode ,examCode' });
    expect(Object.keys(mixed.rows[0])).toEqual(['id', 'title', 'date', 'url', 'technology', 'examCode']);
  });

  it('searches a field only for a caller that asked for it', async () => {
    const store = fakeStore({ content: LIVE_PIECES, certifications: CERTS });
    // "tagging" is in one title and in one live piece's summary.
    const titleOnly = await listRecords(store, 'content', { q: 'tagging' });
    expect(titleOnly.rows.map((row) => row.id)).toEqual(['live-3']);
    const withSummary = await listRecords(store, 'content', { q: 'TAGGING', fields: 'summary' });
    expect(withSummary.rows.map((row) => row.id)).toEqual(['live-1', 'live-3']);
    expect(withSummary.total).toBe(2);
    // The draft's summary says "tagging" too. It is never searched, because it is never a row.
    expect(withSummary.rows.map((row) => row.id)).not.toContain('draft-1');

    expect((await listRecords(store, 'certifications', { q: 'ex-300' })).rows).toEqual([]);
    const byCode = await listRecords(store, 'certifications', { q: 'ex-300', fields: 'examCode' });
    expect(byCode.rows.map((row) => row.id)).toEqual(['cert-2']);
    // Asking for a field the source does not have widens nothing.
    expect((await listRecords(store, 'certifications', { q: 'ex-300', fields: 'summary' })).rows).toEqual([]);
  });

  it('searches the text the row carries: a word past the cut of a long summary is not found', async () => {
    const long = `${'word '.repeat(80)}needle`;
    const store = fakeStore({ content: [{ ...LIVE, id: 'live-9', title: 'Example Piece', Summary: long }] });
    const result = await listRecords(store, 'content', { q: 'needle', fields: 'summary' });
    expect(result.rows).toEqual([]);
    const shown = (await listRecords(store, 'content', { fields: 'summary' })).rows[0].summary;
    expect(shown).not.toContain('needle');
  });

  it('keeps the technology filter, the limit and the technologies on offer as they are', async () => {
    const store = fakeStore({ certifications: CERTS });
    const result = await listRecords(store, 'certifications', {
      fields: 'examCode',
      technology: 'example cloud',
      limit: 1,
    });
    expect(result.rows.map((row) => row.id)).toEqual(['cert-2']);
    expect(result.total).toBe(2);
    expect(result.technologies).toEqual(['Another Vendor', 'Example Cloud']);
  });

  it('refuses a list of names that is too long or not text, without reading the store', async () => {
    const store = fakeStore({ content: LIVE_PIECES });
    for (const fields of ['x'.repeat(RECORD_QUERY_MAX_CHARS + 1), 42, ['summary'], { summary: true }]) {
      const result = await listRecords(store, 'content', { fields });
      expect(result.ok, JSON.stringify(fields)).toBe(false);
      expect(result.reason).toBe(INVALID_INPUT);
      expect(result.error).toMatch(/^fields must be /);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
    // The earlier options are still named first when they are wrong too.
    const both = await listRecords(store, 'content', { limit: 'many', fields: 42 });
    expect(both.error).toBe('limit must be a whole number, 1 or more');
  });

  it('never reaches the rows the evidence import lists, which ask for nothing', async () => {
    const store = fakeStore({ content: LIVE_PIECES, certifications: CERTS });
    for (const source of ['content', 'certifications']) {
      for (const row of await readRecordRows(store, source)) {
        expect(Object.keys(row), row.id).toEqual(['id', 'title', 'date', 'url', 'technology']);
      }
    }
    // And the import's list reads no summary from the database.
    expect(store.queryDocs).toHaveBeenCalledWith('content', LIVE_CONTENT_QUERY, []);
    expect(store.queryDocs).not.toHaveBeenCalledWith('content', LIVE_CONTENT_QUERY_WITH_SUMMARY, []);
  });

  describe('what is read from the database', () => {
    /** The query the store was last asked with. */
    const lastQuery = (store) => store.queryDocs.mock.calls.at(-1)[1];

    /**
     * A store that answers as the database does: only the fields the query
     * selects (every field for `SELECT ... *`).
     */
    function selectingStore(rowsByContainer) {
      const selectedBy = (query) =>
        [...query.split(' FROM c')[0].matchAll(/c\.(\w+)|c\["([^"]+)"\]/g)].map(([, plain, quoted]) => plain || quoted);
      const answer = (query, doc) =>
        query.includes(' * FROM c')
          ? doc
          : Object.fromEntries(Object.entries(doc).filter(([field]) => selectedBy(query).includes(field)));
      return {
        queryDocs: vi.fn(async (container, query) => (rowsByContainer[container] || []).map((doc) => answer(query, doc))),
      };
    }

    it('is the query from before extra fields for a caller that asks for none, with no summary in it', async () => {
      const store = fakeStore({ content: LIVE_PIECES });
      for (const options of [undefined, {}, { q: 'tagging' }, { fields: '' }, { fields: 'examCode' }, { fields: 'Summary' }]) {
        await listRecords(store, 'content', options);
        expect(lastQuery(store), JSON.stringify(options)).toBe(LIVE_CONTENT_QUERY);
      }
      expect(LIVE_CONTENT_QUERY).not.toMatch(/summary/i);
    });

    it('is the query that also selects the summary, only for a caller that asked for the summary', async () => {
      const store = fakeStore({ content: LIVE_PIECES });
      await listRecords(store, 'content', { fields: 'summary' });
      expect(store.queryDocs).toHaveBeenCalledTimes(1);
      expect(store.queryDocs).toHaveBeenCalledWith('content', LIVE_CONTENT_QUERY_WITH_SUMMARY, []);
      await listRecords(store, 'content', { fields: 'examCode, summary' });
      expect(lastQuery(store)).toBe(LIVE_CONTENT_QUERY_WITH_SUMMARY);
    });

    it('is the one query a certification has, asked for the exam code or not: the code is already in it', async () => {
      const store = fakeStore({ certifications: CERTS });
      await listRecords(store, 'certifications');
      await listRecords(store, 'certifications', { fields: 'examCode' });
      expect(store.queryDocs.mock.calls.map(([, query]) => query)).toEqual([
        'SELECT TOP 500 * FROM c',
        'SELECT TOP 500 * FROM c',
      ]);
    });

    it('answers the summary from a store that returns only what the query selects', async () => {
      const store = selectingStore({ content: LIVE_PIECES });
      const asked = await listRecords(store, 'content', { fields: 'summary' });
      expect(asked.rows.map((row) => row.summary)).toEqual([
        'How tagging keeps a bill readable.',
        'Notes on naming resources.',
        '',
      ]);
      // The rows' own fields are the same from either query.
      const plain = await listRecords(store, 'content');
      expect(asked.rows.map(({ summary, ...row }) => row)).toEqual(plain.rows);
      // A certification's code, in either spelling, comes from its one query.
      const certs = selectingStore({
        certifications: [
          { id: 'cert-1', name: 'Example One', issueDate: '2026-02-01', code: 'EX-100' },
          { id: 'cert-2', name: 'Example Two', issueDate: '2026-01-01', Code: 'EX-200' },
        ],
      });
      const coded = await listRecords(certs, 'certifications', { fields: 'examCode' });
      expect(coded.rows.map((row) => row.examCode)).toEqual(['EX-100', 'EX-200']);
    });

    it('is a reader’s second query only when a field it has was asked for, and its ordinary query otherwise', async () => {
      const LABS = { id: 'workshops', page: 'example-page', label: 'Example workshops', minRole: 'editor', agentSection: 'admin.enhanced' };
      const ORDINARY = 'SELECT TOP 500 c.id, c.name FROM c';
      const WITH_NOTES = 'SELECT TOP 500 c.id, c.name, c.notes FROM c';
      const reader = {
        container: 'example-labs',
        listQuery: ORDINARY,
        toRow: (doc) => ({ id: doc.id, title: doc.name, date: null, url: null, technology: '' }),
        fields: { notes: (doc) => String(doc.notes || '') },
      };
      const listerWith = (workshops) =>
        createRecordLister({ sourceById: () => LABS, readers: buildRecordReaders(['workshops'], { workshops }) });
      const store = selectingStore({ 'example-labs': [{ id: 'lab-1', name: 'Example Lab', notes: 'Example notes' }] });

      const two = listerWith({ ...reader, fieldsQuery: WITH_NOTES });
      expect((await two.listRecords(store, 'workshops', { fields: 'notes' })).rows[0].notes).toBe('Example notes');
      expect(lastQuery(store)).toBe(WITH_NOTES);
      for (const options of [{}, { fields: 'summary' }, { q: 'example' }]) {
        await two.listRecords(store, 'workshops', options);
        expect(lastQuery(store), JSON.stringify(options)).toBe(ORDINARY);
      }
      await two.readRecordRows(store, 'workshops');
      expect(lastQuery(store)).toBe(ORDINARY);

      // A reader that names no second query lists with its ordinary one, asked or not.
      const one = listerWith(reader);
      await one.listRecords(store, 'workshops', { fields: 'notes' });
      expect(lastQuery(store)).toBe(ORDINARY);
    });
  });

  it('matches a name letter for letter: another spelling of a field is passed over', async () => {
    const store = fakeStore({ content: LIVE_PIECES, certifications: CERTS });
    const plain = await listRecords(store, 'content');
    for (const fields of ['Summary', 'SUMMARY', 'summary s', 'sum mary']) {
      expect(await listRecords(store, 'content', { fields }), fields).toEqual(plain);
    }
    expect(await listRecords(store, 'certifications', { fields: 'examcode,ExamCode' })).toEqual(
      await listRecords(store, 'certifications')
    );
  });

  it('counts the 100 characters of the list of names after the spaces around it are taken off', async () => {
    const store = fakeStore({ content: LIVE_PIECES });
    const atLimit = `summary,${'x'.repeat(RECORD_QUERY_MAX_CHARS - 'summary,'.length)}`;
    expect(atLimit).toHaveLength(RECORD_QUERY_MAX_CHARS);
    const padded = await listRecords(store, 'content', { fields: `   ${atLimit}   ` });
    expect(padded.ok).toBe(true);
    expect(padded.rows[0]).toHaveProperty('summary');
    expect((await listRecords(store, 'content', { fields: `${atLimit}x` })).ok).toBe(false);
  });

  it('works for a source with a reader of its own, and for one whose reader names no fields', async () => {
    const LABS = { id: 'workshops', page: 'example-page', label: 'Example workshops', minRole: 'editor', agentSection: 'admin.enhanced' };
    const toRow = (doc) => ({ id: doc.id, title: doc.name, date: null, url: null, technology: '' });
    const lister = createRecordLister({
      sourceById: (id) => (id === LABS.id ? LABS : null),
      readers: buildRecordReaders(['workshops'], {
        workshops: {
          container: 'example-labs',
          listQuery: 'SELECT TOP 500 * FROM c',
          toRow,
          fields: { level: (doc) => String(doc.level || '') },
        },
      }),
    });
    const store = fakeStore({ 'example-labs': [{ id: 'lab-1', name: 'Example Lab', level: 'Example level' }] });
    expect((await lister.listRecords(store, 'workshops', { fields: 'level' })).rows).toEqual([
      { id: 'lab-1', title: 'Example Lab', date: null, url: null, technology: '', level: 'Example level' },
    ]);
    expect((await lister.listRecords(store, 'workshops', { q: 'example level', fields: 'level' })).total).toBe(1);

    // A reader handed in without the list of fields at all still answers its rows.
    const bare = createRecordLister({
      sourceById: () => LABS,
      readers: { workshops: { container: 'example-labs', listQuery: 'SELECT TOP 500 * FROM c', accepts: null, toRow } },
    });
    expect((await bare.listRecords(store, 'workshops', { fields: 'level' })).rows).toEqual([
      { id: 'lab-1', title: 'Example Lab', date: null, url: null, technology: '' },
    ]);
  });
});

describe('a source that is pickable and not importable', () => {
  // A made-up fourth source, defined only in this test. Its reader is its
  // own; the evidence import has no reader for it.
  const LABS = Object.freeze({
    id: 'workshops',
    page: 'example-page',
    label: 'Example workshops',
    minRole: 'editor',
    agentSection: 'admin.enhanced',
  });
  const lister = createRecordLister({
    sourceById: (id) => (id === LABS.id ? LABS : recordSourceById(id)),
    readers: buildRecordReaders([...RECORD_SOURCE_IDS, LABS.id], {
      workshops: {
        container: 'example-labs',
        listQuery: 'SELECT TOP 500 * FROM c',
        accepts: (doc) => doc.hidden !== true,
        toRow: (doc) => ({
          id: doc.id,
          title: doc.name,
          date: doc.day || null,
          url: null,
          technology: doc.tool || '',
        }),
      },
    }),
  });
  const LAB_DOCS = [
    { id: 'lab-1', name: 'Example Lab One', day: '2026-02-01', tool: 'Example Tool' },
    { id: 'lab-2', name: 'Example Lab Two', day: '2026-05-01', tool: 'Another Tool' },
    { id: 'lab-3', name: 'Example Hidden Lab', hidden: true },
  ];

  it('lists through listRecords with its own reader, search and filter included', async () => {
    const store = fakeStore({ 'example-labs': LAB_DOCS });
    const all = await lister.listRecords(store, 'workshops');
    expect(store.queryDocs).toHaveBeenCalledWith('example-labs', 'SELECT TOP 500 * FROM c', []);
    expect(all.rows.map((row) => row.id)).toEqual(['lab-2', 'lab-1']);
    expect(all.technologies).toEqual(['Another Tool', 'Example Tool']);
    const searched = await lister.listRecords(store, 'workshops', { q: 'one', technology: 'example tool' });
    expect(searched.rows.map((row) => row.id)).toEqual(['lab-1']);
    expect((await lister.readRecordRows(store, 'workshops')).map((row) => row.id)).toEqual(['lab-2', 'lab-1']);
  });

  it('still lists the three real sources, and is not on the real list itself', async () => {
    const store = fakeStore({ certifications: CERTIFICATIONS, 'example-labs': LAB_DOCS });
    expect((await lister.listRecords(store, 'certifications')).rows).toHaveLength(4);
    // The app's own reads know nothing of it.
    expect(await listRecords(store, 'workshops')).toEqual({ ok: false, reason: UNKNOWN_SOURCE });
    expect(await readRecordRows(store, 'workshops')).toBeNull();
    // And the import has no reader for it: pickable did not make it importable.
    expect(Object.hasOwn(IMPORT_READERS, 'workshops')).toBe(false);
  });

  it('answers an unknown source for a source whose reader is missing', async () => {
    const noReader = createRecordLister({ sourceById: () => LABS, readers: {} });
    expect(await noReader.listRecords(fakeStore(), 'workshops')).toEqual({ ok: false, reason: UNKNOWN_SOURCE });
    expect(await noReader.readRecordRows(fakeStore(), 'workshops')).toBeNull();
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
    expect(await readRecordRows(store, 'workshops')).toBeNull();
  });
});
