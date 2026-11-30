/**
 * What can be recorded as evidence from published content (#1897): exactly
 * what a visitor can open, by the public site's own rule and clauses, not a
 * copy of them. And what a talk records as its technology: the ones chosen
 * for it, then its topic.
 */
import { describe, it, expect } from 'vitest';
import { IMPORT_READERS, isLiveContent, talkTechnologies } from './import-readers.js';
// Loaded here, not inside a test: evidence.js now loads the shared access
// check (record-sources/agent-access.js), which loads the database client,
// and that load must not count against one test's time limit.
import { listImportSources } from './evidence.js';
import { SQL_NOT_SOFT_DELETED, SQL_PUBLIC_CLAUSE, isPublicDocument } from '../public-read-rules.js';

describe('the content reader', () => {
  const reader = IMPORT_READERS.content;

  it('lists live content with the public site clauses', () => {
    expect(reader.listQuery).toContain(`WHERE ${SQL_PUBLIC_CLAUSE} AND ${SQL_NOT_SOFT_DELETED}`);
    // A draft is never public, so the picker does not list one the import would refuse.
    expect(reader.listQuery).toContain(
      '(NOT IS_STRING(c.contentStatus) OR NOT (c.contentStatus IN ("drafting")))',
    );
    expect(reader.listQuery).not.toMatch(/NOT IN/);
  });

  it('accepts by id exactly what the public site shows', () => {
    const cases = [
      { contentStatus: 'published' },
      { contentStatus: 'published_blog' },
      { contentStatus: 'drafting', Live: true },
      { Live: true, softDeleteExpiresAt: '2026-12-20T00:00:00.000Z' },
      { Live: false, contentStatus: 'approved' },
    ];
    for (const doc of cases) {
      expect(reader.accepts(doc), JSON.stringify(doc)).toBe(isPublicDocument(doc));
    }
    expect(reader.accepts).toBe(isLiveContent);
  });

  it('records a piece’s provider as its technology, in either spelling of the field', () => {
    const piece = { id: 'piece-1', title: 'Example Piece', publishedAt: '2026-11-20T09:00:00.000Z' };
    expect(reader.toEvidence({ ...piece, cloudProvider: 'Example Cloud' }).technology).toEqual(['Example Cloud']);
    expect(reader.toEvidence({ ...piece, 'Cloud Provider': 'Example Cloud' }).technology).toEqual(['Example Cloud']);
    // The newer spelling wins when a piece holds both.
    expect(
      reader.toEvidence({ ...piece, cloudProvider: 'Example Cloud', 'Cloud Provider': 'Another Vendor' }).technology,
    ).toEqual(['Example Cloud']);
    expect(reader.toEvidence(piece).technology).toEqual([]);
  });

  it('records an older published spelling, and never a draft', () => {
    expect(isLiveContent({ contentStatus: 'published_news' })).toBe(true);
    expect(isLiveContent({ contentStatus: 'drafting', Live: true })).toBe(false);
    expect(isLiveContent(null)).toBe(false);
  });
});

describe('the talk reader', () => {
  const talk = { id: 'event-101', eventName: 'Example Talk', date: '2026-08-14' };
  const recorded = (fields) => IMPORT_READERS.speaking.toEvidence({ ...talk, ...fields }).technology;

  it('records the technologies chosen for the talk, before its free-text topic', () => {
    expect(recorded({ technologies: ['Azure', 'Terraform'], topic: 'Example Topic' })).toEqual([
      'Azure',
      'Terraform',
    ]);
  });

  it('records the topic, as it always has, for a talk that has chosen no technology', () => {
    expect(recorded({ topic: 'Example Topic' })).toEqual(['Example Topic']);
    expect(recorded({ technologies: [], topic: 'Example Topic' })).toEqual(['Example Topic']);
    expect(recorded({})).toEqual([]);
  });

  it('reads the chosen technologies in one place: text only, trimmed, each once, in the stored order', () => {
    expect(talkTechnologies({ technologies: [' Terraform ', 'Azure', 'Terraform', '', 7] })).toEqual([
      'Terraform',
      'Azure',
    ]);
    for (const doc of [{}, null, undefined, { technologies: 'Azure' }, { technologies: null }]) {
      expect(talkTechnologies(doc), JSON.stringify(doc)).toEqual([]);
    }
  });
});

describe('the import picker', () => {
  it('lists only what the import would accept, whatever shape a row has', async () => {
    const rows = [
      { id: 'live-1', title: 'Example live piece', Live: true, contentStatus: 'published' },
      // Odd data: a status stored as a list reads as "drafting" to the public rule.
      { id: 'odd-1', title: 'Example odd row', Live: true, contentStatus: ['drafting'] },
    ];
    const ctx = {
      store: { queryDocs: async () => rows },
      listKind: async () => [],
    };
    const res = await listImportSources(ctx, { params: { sourceModule: 'content' } }, { user: { oid: 'person-1' } });
    const body = typeof res.body === 'string' ? JSON.parse(res.body) : res.jsonBody || res.body;
    expect(body.items.map((item) => item.id)).toEqual(['live-1']);
  });
});
