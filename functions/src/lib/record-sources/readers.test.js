/**
 * The list of record sources (sources.js) and how each is read (readers.js).
 * What must hold: every source can be read; nothing about where a source
 * lives is written twice; every source names a real role, and a real agent
 * key switch or none at all; each stored record becomes a row of the one
 * shape; the extra fields a row can carry (#1984) are the ones the list
 * names, read the way the Page that owns the record reads them; and a
 * stored recording's row never carries its transcript.
 */
import { describe, it, expect } from 'vitest';
import {
  IMPORT_READERS,
  LIVE_CONTENT_QUERY,
  LIVE_CONTENT_QUERY_WITH_SUMMARY,
  isLiveContent,
} from '../ambassador/import-readers.js';
import { STUDY_GUIDE_URL_MAX_CHARS } from '../admin-crud/cert-values.js';
import {
  PICKABLE_RECORDINGS_QUERY,
  RECORDING_TITLE_MAX_CHARS,
  hasTranscript,
} from '../admin-integrations/recording-picks.js';
import { CAPABILITY_IDS } from '../agent-content/keys.js';
import { ROLE_NAMES } from '../auth/roles.js';
import { pieceAddress } from '../cms/piece-address.js';
import { normalizeManualItem } from '../newsletter/section-edit.js';
import { articlesSection } from '../newsletter/sections.js';
import { EXAM_CODE_MAX_CHARS, RECORD_READERS, buildRecordReaders } from './readers.js';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX,
  RECORD_SOURCES,
  RECORD_SOURCE_IDS,
  agentSectionOf,
  recordSourceById,
} from './sources.js';

/** The sources read through the evidence import's readers: every source the import can file from. */
const IMPORTED_IDS = Object.keys(IMPORT_READERS);

describe('the list of record sources', () => {
  it('names each source once, with a Page, a short label, a real role, and a real agent key switch or none', () => {
    expect(new Set(RECORD_SOURCE_IDS).size).toBe(RECORD_SOURCE_IDS.length);
    for (const source of RECORD_SOURCES) {
      expect(source.page, source.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(source.label.trim().split(/\s+/).length, source.label).toBeLessThanOrEqual(3);
      expect(ROLE_NAMES, source.id).toContain(source.minRole);
      // A switch that exists, or null: never a misspelt name that would open nothing by accident.
      expect([...CAPABILITY_IDS, null], source.id).toContain(source.agentSection);
      expect(Object.isFrozen(source), source.id).toBe(true);
    }
    expect(Object.isFrozen(RECORD_SOURCES)).toBe(true);
  });

  it('says which switch lets an agent key list a source, and that none does for a source that names none', () => {
    expect(agentSectionOf('speaking')).toBe('admin.spotlight');
    expect(agentSectionOf('certifications')).toBe('admin.spotlight');
    expect(agentSectionOf('content')).toBe('admin.pipeline');
    // The stored recordings name no switch, so the picker refuses them to every key.
    expect(recordSourceById('recordings').agentSection).toBeNull();
    expect(agentSectionOf('recordings')).toBeNull();
    // Only that one source names none today. Another that does must be added here on purpose.
    const withNone = RECORD_SOURCES.filter((source) => agentSectionOf(source.id) === null);
    expect(withNone.map((source) => source.id)).toEqual(['recordings']);
    // And a name that is not a source has none either.
    for (const name of ['', 'workshops', 'Recordings', 'constructor', '__proto__', undefined, null]) {
      expect(agentSectionOf(name), String(name)).toBeNull();
    }
  });

  it('gives the stored recordings the role their own Page asks for', () => {
    expect(recordSourceById('recordings')).toMatchObject({
      page: 'recording-hub',
      label: 'Recordings',
      minRole: 'editor',
    });
  });

  it('finds a source by its id and nothing by any other name', () => {
    expect(recordSourceById('speaking')?.page).toBe('speaking');
    expect(recordSourceById('content')?.page).toBe('live-pages');
    for (const name of ['', 'Speaking', 'workshops', 'constructor', 'hasOwnProperty', undefined, null]) {
      expect(recordSourceById(name), String(name)).toBeNull();
    }
  });

  it('answers fewer rows by default than the most it allows', () => {
    expect(RECORD_LIMIT_DEFAULT).toBeGreaterThan(0);
    expect(RECORD_LIMIT_DEFAULT).toBeLessThanOrEqual(RECORD_LIMIT_MAX);
  });
});

describe('the readers', () => {
  it('has one reader for every source on the list, and no other', () => {
    expect(Object.keys(RECORD_READERS).sort()).toEqual([...RECORD_SOURCE_IDS].sort());
  });

  it('reads each source the import can file from with the import’s own container, query and rule, never a copy', () => {
    for (const id of IMPORTED_IDS) {
      expect(RECORD_READERS[id].container, id).toBe(IMPORT_READERS[id].container);
      expect(RECORD_READERS[id].listQuery, id).toBe(IMPORT_READERS[id].listQuery);
      expect(RECORD_READERS[id].accepts, id).toBe(IMPORT_READERS[id].accepts || null);
    }
  });

  it('holds content to the rule "what visitors can open"', () => {
    expect(RECORD_READERS.content.accepts).toBe(isLiveContent);
  });

  it('lists every source the evidence import can file from', () => {
    // The import picker's own route reads its rows from these readers, so an
    // import source that is not a record source could no longer be listed.
    for (const id of Object.keys(IMPORT_READERS)) expect(RECORD_SOURCE_IDS, id).toContain(id);
  });

  describe('a source with a reader of its own', () => {
    // A made-up fourth source, defined only here: it is on no real list.
    const own = {
      workshops: {
        container: 'example-labs',
        listQuery: 'SELECT TOP 500 * FROM c',
        accepts: (doc) => doc.hidden !== true,
        toRow: (doc) => ({ id: doc.id, title: doc.name, date: null, url: null, technology: '' }),
      },
    };

    it('needs no entry in the import’s readers', () => {
      const readers = buildRecordReaders([...RECORD_SOURCE_IDS, 'workshops'], own);
      expect(Object.keys(readers).sort()).toEqual([...RECORD_SOURCE_IDS, 'workshops'].sort());
      expect(readers.workshops.container).toBe('example-labs');
      expect(readers.workshops.accepts({ hidden: true })).toBe(false);
      expect(readers.workshops.toRow({ id: 'lab-1', name: 'Example Lab' }).title).toBe('Example Lab');
      expect(Object.isFrozen(readers.workshops)).toBe(true);
      // The three real sources are still read through the import's readers.
      expect(readers.content.listQuery).toBe(IMPORT_READERS.content.listQuery);
      // And the made-up source did not become importable by being pickable.
      expect(Object.hasOwn(IMPORT_READERS, 'workshops')).toBe(false);
    });

    it('is left out when a part of its reader is missing, and when it has no reader at all', () => {
      const broken = { workshops: { container: 'example-labs', toRow: () => ({}) } };
      expect(Object.hasOwn(buildRecordReaders(['workshops'], broken), 'workshops')).toBe(false);
      expect(Object.hasOwn(buildRecordReaders(['workshops']), 'workshops')).toBe(false);
      expect(Object.hasOwn(buildRecordReaders(['constructor', '__proto__']), 'constructor')).toBe(false);
    });

    it('takes the place of the import’s reader when a source has both', () => {
      const override = { speaking: { ...own.workshops, container: 'example-talks' } };
      expect(buildRecordReaders(['speaking'], override).speaking.container).toBe('example-talks');
    });
  });

  describe('a talk', () => {
    const talk = {
      id: 'event-101',
      eventName: 'Example Talk',
      date: '2026-08-14T00:00:00.000Z',
      eventUrl: 'https://example.com/talk',
      topic: 'Example Topic',
    };

    it('becomes a row with no technology when it has chosen none, whatever its topic says', () => {
      // Every talk saved before the field existed is like this one.
      expect(RECORD_READERS.speaking.toRow(talk)).toEqual({
        id: 'event-101',
        title: 'Example Talk',
        date: '2026-08-14',
        url: 'https://example.com/talk',
        technology: '',
        technologies: [],
      });
    });

    it('becomes a row that lists every technology it names, with the first one as its technology', () => {
      const row = RECORD_READERS.speaking.toRow({ ...talk, technologies: ['Azure', 'Terraform'] });
      expect(row.technologies).toEqual(['Azure', 'Terraform']);
      // The one name kept for anything that reads only `technology`.
      expect(row.technology).toBe('Azure');
    });

    it('reads a stored list that is not clean: text only, trimmed, each name once', () => {
      const technologiesOf = (technologies) =>
        RECORD_READERS.speaking.toRow({ ...talk, technologies }).technologies;
      expect(technologiesOf([' Azure ', 'Azure', '', 7, null, 'Docker'])).toEqual(['Azure', 'Docker']);
      for (const notAList of ['Azure', 42, null, { 0: 'Azure' }]) {
        expect(technologiesOf(notAList), JSON.stringify(notAList)).toEqual([]);
      }
    });

    it('lists the same technologies the evidence import records for it', () => {
      const named = { ...talk, technologies: ['Azure', 'Terraform'] };
      expect(RECORD_READERS.speaking.toRow(named).technologies).toEqual(
        IMPORT_READERS.speaking.toEvidence(named).technology
      );
    });
  });

  it('gives only a talk a list of technologies: the other rows keep their one name', () => {
    const cert = RECORD_READERS.certifications.toRow({ id: 'c', name: 'N', issuer: 'Example Issuer' });
    const piece = RECORD_READERS.content.toRow({ id: 'p', title: 'T', cloudProvider: 'Example Cloud' });
    expect(Object.hasOwn(cert, 'technologies')).toBe(false);
    expect(Object.hasOwn(piece, 'technologies')).toBe(false);
  });

  it('turns a certification into a row whose technology is its issuer', () => {
    const row = RECORD_READERS.certifications.toRow({
      id: 'cert-example',
      name: 'Example Certification',
      issueDate: '2026-03-02',
      verifyUrl: 'https://example.com/verify',
      issuer: ' Example Issuer ',
    });
    expect(row).toEqual({
      id: 'cert-example',
      title: 'Example Certification',
      date: '2026-03-02',
      url: 'https://example.com/verify',
      technology: 'Example Issuer',
    });
  });

  it('reads a certification’s vendor before its issuer, as the evidence import does', () => {
    const cert = { id: 'cert-example', name: 'Example Certification' };
    const technologyOf = (doc) => RECORD_READERS.certifications.toRow(doc).technology;
    expect(technologyOf({ ...cert, vendor: ' Example Vendor ', issuer: 'Example Issuer' })).toBe('Example Vendor');
    expect(technologyOf({ ...cert, vendor: '   ', issuer: 'Example Issuer' })).toBe('Example Issuer');
    expect(technologyOf({ ...cert, vendor: 42, issuer: 'Example Issuer' })).toBe('Example Issuer');
    expect(technologyOf(cert)).toBe('');
    // The same value the import records for the same certification.
    for (const doc of [
      { ...cert, vendor: 'Example Vendor', issuer: 'Example Issuer' },
      { ...cert, issuer: 'Example Issuer' },
      cert,
    ]) {
      const recorded = IMPORT_READERS.certifications.toEvidence(doc).technology;
      expect(technologyOf(doc)).toBe(recorded[0] || '');
    }
  });

  it('reads an issuer stored as a list as its first name, as the Certifications page does', () => {
    const cert = { id: 'cert-example', name: 'Example Certification' };
    const technologyOf = (doc) => RECORD_READERS.certifications.toRow(doc).technology;
    expect(technologyOf({ ...cert, issuer: ['Example Issuer'] })).toBe('Example Issuer');
    expect(technologyOf({ ...cert, issuer: ['  ', 7, ' Example Issuer ', 'Second Issuer'] })).toBe('Example Issuer');
    expect(technologyOf({ ...cert, vendor: ['Example Vendor'], issuer: 'Example Issuer' })).toBe('Example Vendor');
    expect(technologyOf({ ...cert, issuer: [] })).toBe('');
    // The row stays a one-name row, and the import records the same name.
    const stored = { ...cert, issuer: ['Example Issuer'] };
    expect(Object.hasOwn(RECORD_READERS.certifications.toRow(stored), 'technologies')).toBe(false);
    expect(IMPORT_READERS.certifications.toEvidence(stored).technology).toEqual(['Example Issuer']);
  });

  it('turns a live piece into a row whose technology is its provider, in either spelling of the field', () => {
    const piece = {
      id: 'piece-1',
      title: 'Example Piece',
      publishedAt: '2026-11-20T09:00:00.000Z',
      publishedUrl: 'https://example.com/piece',
    };
    expect(RECORD_READERS.content.toRow({ ...piece, cloudProvider: 'Example Cloud' })).toEqual({
      id: 'piece-1',
      title: 'Example Piece',
      date: '2026-11-20',
      url: 'https://example.com/piece',
      technology: 'Example Cloud',
    });
    expect(
      RECORD_READERS.content.toRow({ ...piece, 'Cloud Provider': 'Example Cloud' }).technology
    ).toBe('Example Cloud');
    expect(RECORD_READERS.content.toRow(piece).technology).toBe('');
    // The import records the same technology for the same piece, in either spelling.
    for (const doc of [
      { ...piece, cloudProvider: 'Example Cloud' },
      { ...piece, 'Cloud Provider': 'Example Cloud' },
      { ...piece, cloudProvider: 'Example Cloud', 'Cloud Provider': 'Another Vendor' },
      piece,
    ]) {
      const recorded = IMPORT_READERS.content.toEvidence(doc).technology;
      expect(RECORD_READERS.content.toRow(doc).technology).toBe(recorded[0] || '');
    }
    // The query asks for both spellings, so the older one reaches the row.
    expect(RECORD_READERS.content.listQuery).toContain('c.cloudProvider, c["Cloud Provider"]');
  });

  it('answers an empty technology for a value that is not text', () => {
    expect(RECORD_READERS.certifications.toRow({ id: 'c', name: 'N', issuer: 42 }).technology).toBe('');
    expect(RECORD_READERS.content.toRow({ id: 'p', title: 'T', cloudProvider: ['x'] }).technology).toBe('');
  });

  it('gives a live piece’s row the link the one address rule answers, or null (#1976)', () => {
    const piece = { id: 'piece-1', title: 'Example Piece' };
    for (const doc of [
      { ...piece, slugPageUrl: 'https://example.com/a', publishedUrl: 'https://example.com/b' },
      { ...piece, blogUrl: 'https://example.com/c' },
      { ...piece, cloudProvider: 'Azure', slug: 'example-slug' },
      { ...piece, publicUrl: 'see the notes' },
      piece,
    ]) {
      expect(RECORD_READERS.content.toRow(doc).url, JSON.stringify(doc)).toBe(pieceAddress(doc) || null);
    }
    // An older piece with only a provider and a slug had no link in a picker before.
    expect(RECORD_READERS.content.toRow({ ...piece, cloudProvider: 'Azure', slug: 'example-slug' }).url).toBe(
      'https://hybridcloudworks.com/azure/blog/example-slug'
    );
    expect(RECORD_READERS.content.toRow(piece).url).toBeNull();
  });
});

describe('the extra fields a row can carry (#1984)', () => {
  /** The fields every row has, whatever is asked for. */
  const ROW_FIELDS = ['id', 'title', 'date', 'url', 'technology', 'technologies'];

  it('are, for each source, exactly the names the list of sources gives it', () => {
    for (const source of RECORD_SOURCES) {
      expect(Object.isFrozen(source.fields), source.id).toBe(true);
      expect(Object.keys(RECORD_READERS[source.id].fields).sort(), source.id).toEqual([...source.fields].sort());
      for (const read of Object.values(RECORD_READERS[source.id].fields)) {
        expect(typeof read, source.id).toBe('function');
      }
      expect(Object.isFrozen(RECORD_READERS[source.id].fields), source.id).toBe(true);
    }
    expect(recordSourceById('content').fields).toEqual(['summary']);
    expect(recordSourceById('certifications').fields).toEqual(['examCode', 'studyGuideUrl']);
    expect(recordSourceById('speaking').fields).toEqual([]);
    expect(recordSourceById('recordings').fields).toEqual([]);
  });

  it('never have the name of a field every row has, so asking for one cannot replace it', () => {
    for (const source of RECORD_SOURCES) {
      for (const name of source.fields) expect(ROW_FIELDS, `${source.id}.${name}`).not.toContain(name);
    }
  });

  it('are no part of a row unless asked for: a reader’s row is unchanged by them', () => {
    const piece = RECORD_READERS.content.toRow({ id: 'p', title: 'T', Summary: 'An example summary.' });
    const cert = RECORD_READERS.certifications.toRow({
      id: 'c',
      name: 'N',
      code: 'EX-100',
      studyGuideUrl: 'https://example.com/study-guide',
    });
    expect(Object.keys(piece)).toEqual(['id', 'title', 'date', 'url', 'technology']);
    expect(Object.keys(cert)).toEqual(['id', 'title', 'date', 'url', 'technology']);
  });

  describe('a live piece’s summary', () => {
    const summaryOf = RECORD_READERS.content.fields.summary;

    it('is read from `Summary`, or else `summary`, in that order', () => {
      expect(summaryOf({ Summary: 'From the first field.', summary: 'From the second field.' })).toBe(
        'From the first field.'
      );
      expect(summaryOf({ summary: 'From the second field.' })).toBe('From the second field.');
      expect(summaryOf({ Summary: '', summary: 'From the second field.' })).toBe('From the second field.');
    });

    it('is plain text on one line, with no markup', () => {
      expect(summaryOf({ summary: '  An <b>example</b>\n summary.  ' })).toBe('An example summary.');
    });

    it('is cut to the 280 characters a newsletter block holds, and says so with an ellipsis', () => {
      const long = 'word '.repeat(400);
      const cut = summaryOf({ Summary: long });
      expect(cut).toHaveLength(280);
      expect(cut.endsWith('…')).toBe(true);
      // Exactly 280 is sent whole.
      expect(summaryOf({ Summary: 'x'.repeat(280) })).toBe('x'.repeat(280));
    });

    it('is empty for a piece with no summary, and for a stored value that is not text', () => {
      for (const doc of [{}, { Summary: null }, { summary: '   ' }, { Summary: 42 }, { summary: ['x'] }, { Summary: {} }]) {
        expect(summaryOf(doc), JSON.stringify(doc)).toBe('');
      }
    });

    it('is what the newsletter prints for the same piece in its weekly list', async () => {
      const piece = { title: 'Example Piece', publishedUrl: 'https://example.com/piece' };
      for (const stored of [
        { Summary: 'From the first field.', summary: 'From the second field.' },
        { summary: 'From the second field.' },
        { Summary: `An <i>example</i> ${'long summary '.repeat(60)}` },
        {},
      ]) {
        const doc = { ...piece, ...stored };
        const [item] = await articlesSection.collect({
          store: { queryDocs: async () => [doc] },
          since: new Date(0),
          until: new Date(),
        });
        expect(summaryOf(doc), JSON.stringify(stored)).toBe(item.summary);
      }
    });

    it('is kept as it is when a newsletter block is saved with it', () => {
      const summary = summaryOf({ Summary: `An example ${'long summary '.repeat(60)}` });
      const saved = normalizeManualItem({ title: 'Example Piece', url: 'https://example.com/piece', summary });
      expect(saved.item.summary).toBe(summary);
    });

    describe('and the database', () => {
      /** The fields a query selects, read from the query itself. */
      const selectedBy = (query) =>
        [...query.split(' FROM c ')[0].matchAll(/c\.(\w+)|c\["([^"]+)"\]/g)].map(([, plain, quoted]) => plain || quoted);
      /** A stored piece as a query answers it: only the fields it selects. */
      const asQueried = (query, doc) => {
        const selected = selectedBy(query);
        return Object.fromEntries(Object.entries(doc).filter(([field]) => selected.includes(field)));
      };
      const piece = {
        id: 'piece-1',
        title: 'Example Piece',
        body: 'Example words that the list never reads.',
        publishedUrl: 'https://example.com/piece',
      };
      const STORED = [
        { Summary: 'Only the first field.' },
        { summary: 'Only the second field.' },
        { Summary: 'From the first field.', summary: 'From the second field.' },
      ];

      it('is read with a second query, and only that one selects it', () => {
        expect(RECORD_READERS.content.listQuery).toBe(LIVE_CONTENT_QUERY);
        expect(RECORD_READERS.content.fieldsQuery).toBe(LIVE_CONTENT_QUERY_WITH_SUMMARY);
        expect(selectedBy(RECORD_READERS.content.listQuery)).not.toContain('Summary');
        expect(selectedBy(RECORD_READERS.content.listQuery)).not.toContain('summary');
      });

      it('is the same from the fields the second query selects as from the whole record', () => {
        const { fieldsQuery } = RECORD_READERS.content;
        for (const stored of STORED) {
          const doc = { ...piece, ...stored };
          const whole = summaryOf(doc);
          expect(whole, JSON.stringify(stored)).not.toBe('');
          expect(summaryOf(asQueried(fieldsQuery, doc)), JSON.stringify(stored)).toBe(whole);
        }
      });

      it('is not in what the ordinary query answers, so a caller that did not ask reads none', () => {
        const { listQuery } = RECORD_READERS.content;
        for (const stored of STORED) {
          const queried = asQueried(listQuery, { ...piece, ...stored });
          expect(JSON.stringify(queried), JSON.stringify(stored)).not.toContain('field.');
          expect(summaryOf(queried)).toBe('');
        }
      });

      it('leaves the row itself the same: the second query selects everything the ordinary one does', () => {
        const { listQuery, fieldsQuery, toRow } = RECORD_READERS.content;
        for (const field of selectedBy(listQuery)) expect(selectedBy(fieldsQuery), field).toContain(field);
        const doc = { ...piece, ...STORED[2], cloudProvider: 'Example Cloud', publishedAt: '2026-11-20T09:00:00.000Z' };
        expect(toRow(asQueried(fieldsQuery, doc))).toEqual(toRow(asQueried(listQuery, doc)));
        expect(toRow(asQueried(fieldsQuery, doc))).toEqual(toRow(doc));
      });
    });
  });

  it('are read with a second query only where the ordinary one does not answer them', () => {
    // A talk has no extra field. A certification's query answers whole
    // records, so the exam code, in either spelling, is already in it.
    expect(RECORD_READERS.speaking.fieldsQuery).toBeNull();
    expect(RECORD_READERS.certifications.fieldsQuery).toBeNull();
    expect(RECORD_READERS.certifications.listQuery).toBe('SELECT TOP 500 * FROM c');
    // Only a source that has extra fields may name a query for them.
    for (const source of RECORD_SOURCES) {
      if (source.fields.length === 0) expect(RECORD_READERS[source.id].fieldsQuery, source.id).toBeNull();
    }
  });

  describe('a certification’s exam code', () => {
    const examCodeOf = RECORD_READERS.certifications.fields.examCode;

    it('is the stored code, without the spaces around it', () => {
      expect(examCodeOf({ code: ' EX-100 ' })).toBe('EX-100');
    });

    it('is read from the older spelling `Code` when `code` is not filled in, and from `code` first', () => {
      expect(examCodeOf({ Code: 'EX-100' })).toBe('EX-100');
      expect(examCodeOf({ code: '  ', Code: ' EX-100 ' })).toBe('EX-100');
      expect(examCodeOf({ code: 'EX-100', Code: 'EX-OLD' })).toBe('EX-100');
    });

    it('is the code the evidence import reads for the same certification, in either spelling', () => {
      const cert = { id: 'cert-example', name: 'Example Certification' };
      for (const stored of [{ code: ' EX-100 ' }, { Code: 'EX-100' }, { code: 'EX-100', Code: 'EX-OLD' }]) {
        const doc = { ...cert, ...stored };
        expect(IMPORT_READERS.certifications.toEvidence(doc).description, JSON.stringify(stored)).toBe(
          `Exam ${examCodeOf(doc)}`
        );
      }
      expect(IMPORT_READERS.certifications.toEvidence(cert).description).toBe('');
      expect(examCodeOf(cert)).toBe('');
    });

    it('is empty for a certification with no code, and for a stored value that is not text', () => {
      for (const doc of [{}, { code: null }, { code: '   ' }, { code: 104 }, { code: ['EX-100'] }]) {
        expect(examCodeOf(doc), JSON.stringify(doc)).toBe('');
      }
    });

    it('keeps every character inside the code: nothing is tidied the way a summary is', () => {
      // A summary is cleaned up for a newsletter (tags dropped, spaces joined).
      // A code is not prose: the same clean-up would turn `EX <100>` into `EX`.
      expect(examCodeOf({ code: 'EX <100>' })).toBe('EX <100>');
      expect(examCodeOf({ code: 'EX  100' })).toBe('EX  100');
      expect(examCodeOf({ Code: ' A&B <i>x</i> ' })).toBe('A&B <i>x</i>');
    });

    it('is cut with no mark added, and never ends in a space left by the cut', () => {
      const long = `${'X'.repeat(EXAM_CODE_MAX_CHARS - 1)} tail`;
      expect(examCodeOf({ code: long })).toBe('X'.repeat(EXAM_CODE_MAX_CHARS - 1));
    });

    it('is cut when it is far longer than any code', () => {
      const cut = examCodeOf({ code: 'X'.repeat(EXAM_CODE_MAX_CHARS + 60) });
      expect(cut).toHaveLength(EXAM_CODE_MAX_CHARS);
      expect(examCodeOf({ code: 'X'.repeat(EXAM_CODE_MAX_CHARS) })).toBe('X'.repeat(EXAM_CODE_MAX_CHARS));
    });
  });

  describe('a certification’s study guide link', () => {
    const studyGuideUrlOf = RECORD_READERS.certifications.fields.studyGuideUrl;

    it('is the stored link, without the spaces around it', () => {
      expect(studyGuideUrlOf({ studyGuideUrl: ' https://example.com/study-guide ' })).toBe(
        'https://example.com/study-guide'
      );
    });

    it('is empty for a certification saved before the field existed, and for one that stores none', () => {
      const older = {
        id: 'cert-example',
        name: 'Example Certification',
        code: 'EX-100',
        learnUrl: 'https://example.com/learn',
      };
      expect(studyGuideUrlOf(older)).toBe('');
      for (const stored of [null, '', '   ', undefined]) {
        expect(studyGuideUrlOf({ ...older, studyGuideUrl: stored }), String(stored)).toBe('');
      }
    });

    it('is empty for a stored value the study guide run would refuse: anything but a whole https:// address', () => {
      for (const stored of [
        'http://example.com/study-guide',
        'HTTPS://example.com/study-guide',
        'example.com/study-guide',
        '/study-guide',
        'https://',
        'https://example.com/study guide',
        'javascript:alert(1)',
        42,
        ['https://example.com/study-guide'],
        { href: 'https://example.com/study-guide' },
      ]) {
        expect(studyGuideUrlOf({ studyGuideUrl: stored }), JSON.stringify(stored)).toBe('');
      }
    });

    it('is empty for a link longer than a certification may store, and whole at exactly that length', () => {
      const atLimit = `https://example.com/${'x'.repeat(STUDY_GUIDE_URL_MAX_CHARS - 'https://example.com/'.length)}`;
      expect(atLimit).toHaveLength(STUDY_GUIDE_URL_MAX_CHARS);
      expect(studyGuideUrlOf({ studyGuideUrl: atLimit })).toBe(atLimit);
      expect(studyGuideUrlOf({ studyGuideUrl: `${atLimit}x` })).toBe('');
    });

    it('is never the provider’s page or the verify link: only its own field is read', () => {
      const doc = {
        id: 'cert-example',
        name: 'Example Certification',
        verifyUrl: 'https://example.com/verify',
        learnUrl: 'https://example.com/learn',
      };
      expect(studyGuideUrlOf(doc)).toBe('');
      // The row's own link stays the verify link, whatever the study guide link is.
      const withGuide = { ...doc, studyGuideUrl: 'https://example.com/study-guide' };
      expect(RECORD_READERS.certifications.toRow(withGuide).url).toBe('https://example.com/verify');
      // And no extra field ever sends the provider's page.
      const sent = Object.values(RECORD_READERS.certifications.fields).map((read) => read(withGuide));
      expect(JSON.stringify(sent)).not.toContain('https://example.com/learn');
    });
  });

  it('are kept for a source with a reader of its own, without anything that cannot read a record', () => {
    const own = {
      workshops: {
        container: 'example-labs',
        listQuery: 'SELECT TOP 500 * FROM c',
        toRow: (doc) => ({ id: doc.id, title: doc.name, date: null, url: null, technology: '' }),
        fields: { level: (doc) => String(doc.level || ''), broken: 'not a function', missing: null },
      },
    };
    const { workshops } = buildRecordReaders(['workshops'], own);
    expect(Object.keys(workshops.fields)).toEqual(['level']);
    expect(workshops.fields.level({ level: 'Example level' })).toBe('Example level');
    expect(Object.isFrozen(workshops.fields)).toBe(true);
    // It names no second query, so it has none; one that names a query keeps it; anything else is none.
    expect(workshops.fieldsQuery).toBeNull();
    const second = 'SELECT TOP 500 c.id, c.name, c.level FROM c';
    expect(buildRecordReaders(['workshops'], { workshops: { ...own.workshops, fieldsQuery: second } }).workshops.fieldsQuery).toBe(second);
    for (const notAQuery of ['', 42, null, { text: second }]) {
      const built = buildRecordReaders(['workshops'], { workshops: { ...own.workshops, fieldsQuery: notAQuery } });
      expect(built.workshops.fieldsQuery, JSON.stringify(notAQuery)).toBeNull();
    }
    // A reader that names none has none, and one whose list is not a list of fields has none either.
    const none = buildRecordReaders(['workshops'], { workshops: { ...own.workshops, fields: undefined } });
    expect(none.workshops.fields).toEqual({});
    const odd = buildRecordReaders(['workshops'], { workshops: { ...own.workshops, fields: 'summary' } });
    expect(odd.workshops.fields).toEqual({});
  });
});

describe('a stored recording (#1984)', () => {
  const reader = RECORD_READERS.recordings;
  const TRANSCRIPT = 'Speaker 1: example words that no picker row may carry.';
  /** A stored recording with everything the Recording Hub may keep on one. */
  const recording = {
    id: 'rec-1',
    title: ' Example Recording ',
    createdAt: '2026-11-12T09:30:00.000Z',
    recordedAt: '2026-11-10T18:00:00.000Z',
    source: 'manual_upload',
    status: 'new',
    transcript: TRANSCRIPT,
    segments: [{ speaker: 'Speaker 1', text: 'example words that no picker row may carry.' }],
    summary: 'Example words, summed up.',
    audioUrl: 'https://example.com/audio.mp3',
    uploadPath: 'uploads/example.mp3',
  };
  /** The fields a query selects, read from the query itself. */
  const selectedBy = (query) => [...query.split(' FROM c ')[0].matchAll(/c\.(\w+)/g)].map(([, field]) => field);

  it('has a reader of its own, and is not importable as evidence by being pickable', () => {
    expect(reader.container).toBe('recordings');
    expect(reader.listQuery).toBe(PICKABLE_RECORDINGS_QUERY);
    expect(Object.hasOwn(IMPORT_READERS, 'recordings')).toBe(false);
  });

  it('becomes a row of its title and the day it was stored, with no link and no technology', () => {
    expect(reader.toRow(recording)).toEqual({
      id: 'rec-1',
      title: 'Example Recording',
      date: '2026-11-12',
      url: null,
      technology: '',
    });
    // The same keys, in the same order, as every other source's row.
    expect(Object.keys(reader.toRow(recording))).toEqual(['id', 'title', 'date', 'url', 'technology']);
    expect(Object.hasOwn(reader.toRow(recording), 'technologies')).toBe(false);
  });

  it('never carries the transcript, or anything else the recording holds, even when the whole record is read', () => {
    const row = JSON.stringify(reader.toRow(recording));
    for (const kept of ['example words', 'summed up', 'audio.mp3', 'uploads/', 'Speaker 1']) {
      expect(row, kept).not.toContain(kept);
    }
  });

  it('has no extra field and no second query, so nothing more can be asked for', () => {
    expect(reader.fields).toEqual({});
    expect(reader.fieldsQuery).toBeNull();
  });

  it('is listed by a query that selects three small fields and never the transcript', () => {
    expect(selectedBy(reader.listQuery)).toEqual(['id', 'title', 'createdAt']);
    expect(reader.listQuery.split(' FROM c ')[0]).not.toMatch(/transcript|segments|summary|\*/i);
    // A row made from only those fields is the row made from the whole record.
    const queried = Object.fromEntries(
      Object.entries(recording).filter(([field]) => selectedBy(reader.listQuery).includes(field))
    );
    expect(reader.toRow(queried)).toEqual(reader.toRow(recording));
  });

  it('is held to "has a transcript" by the query itself, tested in the database', () => {
    // The rule is the WHERE clause, so no transcript is read here to decide.
    // No test runs this text against the real database.
    expect(reader.listQuery).toContain('WHERE IS_STRING(c.transcript) AND LENGTH(TRIM(c.transcript)) > 0');
    expect(reader.listQuery).toMatch(/^SELECT TOP 500 /);
    // So the reader names no rule of its own: the rows it is given lack the transcript.
    expect(reader.accepts).toBeNull();
  });

  it('has the same rule in JavaScript, for a whole record read by id', () => {
    expect(hasTranscript(recording)).toBe(true);
    for (const transcript of ['', '   ', '\n\t', null, undefined, 42, ['words'], { text: 'words' }]) {
      expect(hasTranscript({ ...recording, transcript }), JSON.stringify(transcript)).toBe(false);
    }
    expect(hasTranscript(null)).toBe(false);
    expect(hasTranscript(undefined)).toBe(false);
  });

  it('is listed whatever its status, archived included, as the Recording Hub’s own list does', () => {
    // No status is asked of the database, and none is read from a record.
    expect(reader.listQuery).not.toMatch(/status|archived/i);
    for (const status of ['new', 'processing', 'routed', 'failed', 'archived']) {
      expect(reader.toRow({ ...recording, status }), status).toEqual(reader.toRow(recording));
      expect(hasTranscript({ ...recording, status }), status).toBe(true);
    }
  });

  it('has its title cut to 300 characters, with no mark added and no space left at the cut', () => {
    expect(RECORDING_TITLE_MAX_CHARS).toBe(300);
    const long = 'x'.repeat(RECORDING_TITLE_MAX_CHARS + 50);
    expect(reader.toRow({ ...recording, title: long }).title).toBe('x'.repeat(RECORDING_TITLE_MAX_CHARS));
    // Exactly 300 is kept whole, and a cut that would end in a space ends before it.
    expect(reader.toRow({ ...recording, title: 'x'.repeat(300) }).title).toBe('x'.repeat(300));
    const spaced = `${'x'.repeat(299)} tail`;
    expect(reader.toRow({ ...recording, title: spaced }).title).toBe('x'.repeat(299));
    // The name given to a recording with no title is held to the same length.
    expect(reader.toRow({ id: 'i'.repeat(400) }).title).toHaveLength(300);
  });

  it('is named by its id when it has no title, and has no date when none is stored', () => {
    expect(reader.toRow({ id: 'rec-2' })).toEqual({
      id: 'rec-2',
      title: 'Recording rec-2',
      date: null,
      url: null,
      technology: '',
    });
    expect(reader.toRow({ id: 'rec-3', title: '   ', createdAt: 'not a date' }).title).toBe('Recording rec-3');
    expect(reader.toRow({ id: 'rec-3', title: 42, createdAt: 'not a date' }).date).toBeNull();
  });
});
