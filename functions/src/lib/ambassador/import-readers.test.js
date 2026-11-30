/**
 * What can be recorded as evidence from published content (#1897): exactly
 * what a visitor can open, by the public site's own rule and clauses, not a
 * copy of them. And what a talk records as its technology: the ones chosen
 * for it, then its topic. And a live piece's link: the one rule's answer
 * (cms/piece-address.js, #1976), the same for a listed row as for the whole
 * record.
 */
import { describe, it, expect } from 'vitest';
import { IMPORT_READERS, isLiveContent, talkTechnologies } from './import-readers.js';
// Loaded here, not inside a test: evidence.js now loads the shared access
// check (record-sources/agent-access.js), which loads the database client,
// and that load must not count against one test's time limit.
import { listImportSources } from './evidence.js';
import { SQL_NOT_SOFT_DELETED, SQL_PUBLIC_CLAUSE, isPublicDocument } from '../public-read-rules.js';
import { ADDRESS_READS, pieceAddress } from '../cms/piece-address.js';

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

describe('a live piece’s link (#1976)', () => {
  const reader = IMPORT_READERS.content;
  const piece = { id: 'piece-1', title: 'Example Piece', publishedAt: '2026-11-20T09:00:00.000Z' };
  const SITE = 'https://hybridcloudworks.com';

  /** The fields the list query selects, read from the query itself. */
  const selected = [...reader.listQuery.split(' FROM c ')[0].matchAll(/c\.(\w+)|c\["([^"]+)"\]/g)].map(
    ([, plain, quoted]) => plain || quoted,
  );
  /** A stored piece as the list query answers it: only the fields it selects. */
  const asQueried = (doc) => Object.fromEntries(Object.entries(doc).filter(([field]) => selected.includes(field)));

  it('is the one rule’s answer, in the row and in its snapshot, or null when the piece has none', () => {
    const docs = [
      { ...piece, slugPageUrl: 'https://example.com/a', publishedUrl: 'https://example.com/b' },
      { ...piece, blogUrl: 'https://example.com/c' },
      { ...piece, curatedSubpagePath: '/azure/blog/example-piece' },
      { ...piece, cloudProvider: 'Azure', slug: 'example-slug', type: 'blog' },
      piece,
    ];
    for (const doc of docs) {
      const seed = reader.toEvidence(doc);
      expect(seed.url, JSON.stringify(doc)).toBe(pieceAddress(doc) || null);
      expect(seed.snapshot.url).toBe(seed.url);
    }
    expect(reader.toEvidence(piece).url).toBeNull();
  });

  it('gives an older piece the link Live Pages shows for it, where it had none or another one before', () => {
    // Only the blog address on file: no link before.
    expect(reader.toEvidence({ ...piece, blogUrl: 'https://example.com/c' }).url).toBe('https://example.com/c');
    // Only a provider and a slug: no link before.
    expect(reader.toEvidence({ ...piece, 'Cloud Provider': 'Azure', Slug: 'example-slug' }).url).toBe(
      `${SITE}/azure/blog/example-slug`,
    );
    // Two address fields that differ: the other one before.
    expect(
      reader.toEvidence({ ...piece, slugPageUrl: 'https://example.com/a', publishedUrl: 'https://example.com/b' }).url,
    ).toBe('https://example.com/a');
  });

  it('leaves a piece published the way a publish writes it with the link it had', () => {
    const address = `${SITE}/azure/blog/example-piece`;
    const published = {
      ...piece,
      curatedSubpagePath: '/azure/blog/example-piece',
      slugPageUrl: address,
      publishedUrl: address,
      publicUrl: address,
    };
    expect(reader.toEvidence(published).url).toBe(address);
  });

  it('selects every field the rule reads, each once, so a listed row and the whole record agree', () => {
    for (const field of ADDRESS_READS) expect(selected, field).toContain(field);
    expect(new Set(selected).size, 'a field is selected twice').toBe(selected.length);
    // The picker's row comes from the query's fields; the import reads the whole record.
    const whole = {
      ...piece,
      body: 'Example words that the list never reads.',
      blogUrl: 'https://example.com/c',
      provider: 'Example Cloud',
      Slug: 'example-slug',
      publishTarget: 'framework',
      contentType: 'framework',
    };
    for (const drop of [[], ['blogUrl'], ['blogUrl', 'provider'], ['blogUrl', 'Slug']]) {
      const doc = Object.fromEntries(Object.entries(whole).filter(([field]) => !drop.includes(field)));
      expect(reader.toEvidence(asQueried(doc)).url, drop.join()).toBe(reader.toEvidence(doc).url);
    }
    expect(reader.toEvidence(asQueried(whole)).url).toBe('https://example.com/c');
    expect(reader.toEvidence(asQueried({ ...whole, blogUrl: '' })).url).toBe(
      `${SITE}/examplecloud/frameworks/example-slug`,
    );
  });

  it('still lists and files only what visitors can open', () => {
    expect(reader.accepts).toBe(isLiveContent);
    expect(reader.listQuery).toContain(`WHERE ${SQL_PUBLIC_CLAUSE} AND ${SQL_NOT_SOFT_DELETED}`);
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
