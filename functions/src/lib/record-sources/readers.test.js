/**
 * The list of record sources (sources.js) and how each is read (readers.js).
 * What must hold: every source can be read; nothing about where a source
 * lives is written twice; every source names a real role and a real agent
 * key switch; and each stored record becomes a row of the one shape.
 */
import { describe, it, expect } from 'vitest';
import { IMPORT_READERS, isLiveContent } from '../ambassador/import-readers.js';
import { CAPABILITY_IDS } from '../agent-content/keys.js';
import { ROLE_NAMES } from '../auth/roles.js';
import { pieceAddress } from '../cms/piece-address.js';
import { RECORD_READERS, buildRecordReaders } from './readers.js';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_LIMIT_MAX,
  RECORD_SOURCES,
  RECORD_SOURCE_IDS,
  recordSourceById,
} from './sources.js';

describe('the list of record sources', () => {
  it('names each source once, with a Page, a short label, a real role and a real agent key switch', () => {
    expect(new Set(RECORD_SOURCE_IDS).size).toBe(RECORD_SOURCE_IDS.length);
    for (const source of RECORD_SOURCES) {
      expect(source.page, source.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(source.label.trim().split(/\s+/).length, source.label).toBeLessThanOrEqual(3);
      expect(ROLE_NAMES, source.id).toContain(source.minRole);
      expect(CAPABILITY_IDS, source.id).toContain(source.agentSection);
      expect(Object.isFrozen(source), source.id).toBe(true);
    }
    expect(Object.isFrozen(RECORD_SOURCES)).toBe(true);
  });

  it('finds a source by its id and nothing by any other name', () => {
    expect(recordSourceById('speaking')?.page).toBe('speaking');
    expect(recordSourceById('content')?.page).toBe('live-pages');
    for (const name of ['', 'Speaking', 'labs', 'constructor', 'hasOwnProperty', undefined, null]) {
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

  it('reads each source with the import’s own container, query and rule, never a copy', () => {
    for (const id of RECORD_SOURCE_IDS) {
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
      labs: {
        container: 'example-labs',
        listQuery: 'SELECT TOP 500 * FROM c',
        accepts: (doc) => doc.hidden !== true,
        toRow: (doc) => ({ id: doc.id, title: doc.name, date: null, url: null, technology: '' }),
      },
    };

    it('needs no entry in the import’s readers', () => {
      const readers = buildRecordReaders([...RECORD_SOURCE_IDS, 'labs'], own);
      expect(Object.keys(readers).sort()).toEqual([...RECORD_SOURCE_IDS, 'labs'].sort());
      expect(readers.labs.container).toBe('example-labs');
      expect(readers.labs.accepts({ hidden: true })).toBe(false);
      expect(readers.labs.toRow({ id: 'lab-1', name: 'Example Lab' }).title).toBe('Example Lab');
      expect(Object.isFrozen(readers.labs)).toBe(true);
      // The three real sources are still read through the import's readers.
      expect(readers.content.listQuery).toBe(IMPORT_READERS.content.listQuery);
      // And the made-up source did not become importable by being pickable.
      expect(Object.hasOwn(IMPORT_READERS, 'labs')).toBe(false);
    });

    it('is left out when a part of its reader is missing, and when it has no reader at all', () => {
      const broken = { labs: { container: 'example-labs', toRow: () => ({}) } };
      expect(Object.hasOwn(buildRecordReaders(['labs'], broken), 'labs')).toBe(false);
      expect(Object.hasOwn(buildRecordReaders(['labs']), 'labs')).toBe(false);
      expect(Object.hasOwn(buildRecordReaders(['constructor', '__proto__']), 'constructor')).toBe(false);
    });

    it('takes the place of the import’s reader when a source has both', () => {
      const override = { speaking: { ...own.labs, container: 'example-talks' } };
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
