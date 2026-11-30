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
import { RECORD_READERS } from './readers.js';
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

  it('turns a talk into a row with no technology, because a talk does not record one yet', () => {
    const row = RECORD_READERS.speaking.toRow({
      id: 'event-101',
      eventName: 'Example Talk',
      date: '2026-08-14T00:00:00.000Z',
      eventUrl: 'https://example.com/talk',
      topic: 'Example Topic',
    });
    expect(row).toEqual({
      id: 'event-101',
      title: 'Example Talk',
      date: '2026-08-14',
      url: 'https://example.com/talk',
      technology: '',
    });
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
    // The query asks for both spellings, so the older one reaches the row.
    expect(RECORD_READERS.content.listQuery).toContain('c.cloudProvider, c["Cloud Provider"]');
  });

  it('answers an empty technology for a value that is not text', () => {
    expect(RECORD_READERS.certifications.toRow({ id: 'c', name: 'N', issuer: 42 }).technology).toBe('');
    expect(RECORD_READERS.content.toRow({ id: 'p', title: 'T', cloudProvider: ['x'] }).technology).toBe('');
  });
});
