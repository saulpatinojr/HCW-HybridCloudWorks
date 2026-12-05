/**
 * The server's readers of a live piece's address all use the one rule
 * (piece-address.js pieceAddress, #1976), since #1991: `publicUrlOf` (the
 * newsletter, social captions, related posts, the image re-host report and
 * the podcast's episode notes) and the weekly link check. Each query whose
 * rows reach the rule selects every field it reads, once, so a row answers
 * as the whole document would.
 */
import { describe, it, expect, vi } from 'vitest';
import { ADDRESS_READS, SITE_ORIGIN, pieceAddress } from './piece-address.js';
import { publicUrlOf } from './publish-slugs.js';
import { CANDIDATE_QUERY } from './rehost-images.js';
import { collectLiveLinkTargets, createLinkCheck } from '../timers/link-check.js';
import { articlesSection } from '../newsletter/sections.js';
import { fetchPublishedCorpus } from '../content/forge-store.js';

const PIECE = `${SITE_ORIGIN}/azure/blog/example-piece`;

/** The fields a query projects, in order, read from the query itself. */
function projected(query) {
  const select = query.split(/\sFROM c\b/)[0];
  return [...select.matchAll(/c\.(\w+)|c\["([^"]+)"\]/g)].map(([, plain, quoted]) => plain || quoted);
}

describe('publicUrlOf is the one rule (#1991)', () => {
  it('answers what pieceAddress answers, for the shapes it used to read its own way', () => {
    const pieces = [
      { publishedUrl: PIECE },
      { slugPageUrl: PIECE, publishedUrl: 'https://example.com/older' },
      { slugPageUrl: '/azure/blog/example-piece' },
      { curatedSubpagePath: '/azure/blog/example-piece' },
      { blogUrl: PIECE },
      { cloudProvider: 'Azure', slug: 'example-piece' },
      {},
    ];
    for (const piece of pieces) expect(publicUrlOf(piece), JSON.stringify(piece)).toBe(pieceAddress(piece));
  });

  it('trusts slugPageUrl first, as every other reader does', () => {
    expect(publicUrlOf({ slugPageUrl: PIECE, publishedUrl: 'https://example.com/older' })).toBe(PIECE);
  });

  it('never joins the site to a slugPageUrl that already holds a whole address', () => {
    // Before #1991: `https://hybridcloudworks.com` + the whole address.
    expect(publicUrlOf({ slugPageUrl: PIECE })).toBe(PIECE);
  });

  it('is empty, not a guess, for a piece with nothing to make an address from', () => {
    expect(publicUrlOf({})).toBe('');
    expect(publicUrlOf({ provider: 'Example Cloud', slug: 'example-slug' })).toBe('');
  });
});

describe('the weekly link check probes the address the rule gives (#1991)', () => {
  it('checks a piece reachable only through blogUrl, or only through its provider and slug', () => {
    expect(collectLiveLinkTargets({ blogUrl: PIECE }, 'd')).toEqual([
      { docId: 'd', kind: 'page', url: PIECE },
    ]);
    expect(
      collectLiveLinkTargets({ cloudProvider: 'Azure', slug: 'example-piece' }, 'd'),
    ).toEqual([{ docId: 'd', kind: 'page', url: PIECE }]);
  });

  it('probes a path stored in slugPageUrl as that page on the site, not as a relative address', () => {
    expect(collectLiveLinkTargets({ slugPageUrl: '/azure/blog/example-piece' }, 'd')).toEqual([
      { docId: 'd', kind: 'page', url: PIECE },
    ]);
  });

  it('probes nothing for a stored value that is not an address', () => {
    expect(collectLiveLinkTargets({ slugPageUrl: 'not an address' }, 'd')).toEqual([]);
  });

  it('its query selects every field the rule reads, once', async () => {
    const queryDocs = vi.fn(async () => []);
    const store = { queryDocs, readDoc: vi.fn(async () => null), upsertDoc: vi.fn(), patchDoc: vi.fn() };
    await createLinkCheck({ store, fetch: vi.fn(), log: {} })
      .run()
      .catch(() => {});
    const [, query] = queryDocs.mock.calls[0];
    const fields = projected(query);
    for (const field of ADDRESS_READS) expect(fields, field).toContain(field);
    expect(new Set(fields).size).toBe(fields.length);
  });
});

describe('the queries whose rows reach publicUrlOf select every field the rule reads, once', () => {
  const assertReads = (query) => {
    const fields = projected(query);
    for (const field of ADDRESS_READS) expect(fields, field).toContain(field);
    expect(new Set(fields).size, 'a field is selected twice').toBe(fields.length);
  };

  it('the newsletter’s new articles', async () => {
    const queryDocs = vi.fn(async () => []);
    await articlesSection.collect({ store: { queryDocs }, since: new Date(0), until: new Date() });
    assertReads(queryDocs.mock.calls[0][1]);
  });

  it('the related-posts corpus', async () => {
    const queryDocs = vi.fn(async () => []);
    await fetchPublishedCorpus({ store: { queryDocs }, log: {} });
    assertReads(queryDocs.mock.calls[0][1]);
  });

  it('the image re-host report', () => {
    assertReads(CANDIDATE_QUERY);
  });
});
