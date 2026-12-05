/**
 * The one rule three surfaces share (#577).
 *
 * The Live Pages report, the Social Hub's composer and the Link Hub's push
 * list each carried their own copy of this, with a comment in two of them
 * claiming they matched LivePagesPage. `isLiveRecord` genuinely did, byte for
 * byte. `getLiveUrl` did not — see the module header.
 *
 * Since #1976 the server works out a live piece's address by the same rule;
 * pieceAddressMirror.test.js holds the two together.
 */
import { describe, expect, it } from 'vitest';
import {
  LIVE_URL_FIELDS,
  curatedUrl,
  getLiveUrl,
  hasAnyAddressValue,
  isLiveRecord,
  wholeAddress,
} from './livePages';

describe('hasAnyAddressValue, what Live Pages lists by (#1976)', () => {
  it('is true for anything an address could come from, web address or not', () => {
    for (const item of [
      { slugPageUrl: 'https://example.com/a' },
      { publishedUrl: 'see the notes' },
      { blogUrl: 42 },
      { publicUrl: '   ' },
      { curatedSubpagePath: '/azure/blog/example-piece' },
      { curatedSubpagePath: '/azure/blog/two words' },
      { cloudProvider: 'Azure', slug: 'example-slug' },
      { 'Cloud Provider': 'Azure', Slug: 'two words' },
    ]) {
      expect(hasAnyAddressValue(item), JSON.stringify(item)).toBe(true);
    }
  });

  it('is false for a record with nothing in any of those places', () => {
    for (const item of [
      null,
      undefined,
      {},
      { title: 'Example Piece' },
      { slugPageUrl: '', publishedUrl: null, blogUrl: undefined, publicUrl: 0 },
      { curatedSubpagePath: '' },
      { cloudProvider: 'Azure' },
      { slug: 'example-slug' },
    ]) {
      expect(hasAnyAddressValue(item), JSON.stringify(item)).toBe(false);
    }
  });

  it('is true whenever the record has an address', () => {
    for (const item of [
      { publicUrl: 'https://example.com/d' },
      { curatedSubpagePath: 'azure/blog/example-piece' },
      { provider: 'Azure', slug: 'example-slug', type: 'framework' },
    ]) {
      expect(getLiveUrl(item)).not.toBe('');
      expect(hasAnyAddressValue(item)).toBe(true);
    }
  });
});

describe('isLiveRecord', () => {
  it('accepts each of the three ways a record says it is live', () => {
    expect(isLiveRecord({ Live: true })).toBe(true);
    expect(isLiveRecord({ Status: 'Live' })).toBe(true);
    expect(isLiveRecord({ contentStatus: 'published_blog' })).toBe(true);
  });

  it('refuses a record that says nothing', () => {
    expect(isLiveRecord({})).toBe(false);
    expect(isLiveRecord({ Live: false })).toBe(false);
    expect(isLiveRecord({ contentStatus: 'draft' })).toBe(false);
    expect(isLiveRecord(null)).toBe(false);
  });

  it("is the public site's rule: a bare `published` is live, an unknown `published_*` and a draft are not (#1992)", () => {
    // The public site serves a `published` piece whatever its flag says, so
    // a visitor can open it and Live Pages lists it.
    expect(isLiveRecord({ contentStatus: 'published', Live: true })).toBe(true);
    expect(isLiveRecord({ contentStatus: 'published', Live: false })).toBe(true);
    // A status the public site does not admit, without the flag, is not.
    expect(isLiveRecord({ contentStatus: 'published_live' })).toBe(false);
    // A draft is never live, even marked Live.
    expect(isLiveRecord({ contentStatus: 'drafting', Live: true })).toBe(false);
    expect(isLiveRecord({ contentStatus: 'drafting', Status: 'Live' })).toBe(false);
  });

  it('soft-deletion wins outright, even over an explicit Live', () => {
    // A record can still say Live while it is inside the delete window, and
    // offering the operator a page that is about to stop existing is worse
    // than omitting one.
    expect(isLiveRecord({ Live: true, softDeletedAt: '2026-09-01' })).toBe(false);
    expect(isLiveRecord({ Status: 'Live', softDeleteExpiresAt: '2026-10-01' })).toBe(false);
  });
});

describe('getLiveUrl', () => {
  const A = 'https://example.com/a';
  const B = 'https://example.com/b';
  const C = 'https://example.com/c';
  const D = 'https://example.com/d';

  it('trusts the explicit URL fields in order', () => {
    expect(getLiveUrl({ slugPageUrl: A, publishedUrl: B })).toBe(A);
    expect(getLiveUrl({ publishedUrl: B, blogUrl: C })).toBe(B);
    expect(getLiveUrl({ blogUrl: C, publicUrl: D })).toBe(C);
    expect(getLiveUrl({ publicUrl: D })).toBe(D);
  });

  it('answers a whole web address or nothing, never a field as it was stored (#1976)', () => {
    // A field that holds something else is passed over for the next one.
    expect(getLiveUrl({ slugPageUrl: 'see the notes', publishedUrl: B })).toBe(B);
    expect(getLiveUrl({ slugPageUrl: 'example.com/a', blogUrl: C })).toBe(C);
    expect(getLiveUrl({ slugPageUrl: 'https://example.com/a b', publicUrl: D })).toBe(D);
    expect(getLiveUrl({ slugPageUrl: 'javascript:alert(1)' })).toBe('');
    expect(getLiveUrl({ publishedUrl: 42, blogUrl: { href: A } })).toBe('');
    // The spaces around a stored value do not count.
    expect(getLiveUrl({ slugPageUrl: `  ${A} ` })).toBe(A);
  });

  it('reads a path on the site in an address field as that page on the site', () => {
    expect(getLiveUrl({ slugPageUrl: '/azure/blog/example-piece', publishedUrl: B })).toBe(
      'https://hybridcloudworks.com/azure/blog/example-piece'
    );
    // Two slashes start an address on another site, not a path on this one.
    expect(getLiveUrl({ slugPageUrl: '//example.com/a', publishedUrl: B })).toBe(B);
  });

  it('falls back to the curated path, with or without its leading slash', () => {
    expect(getLiveUrl({ curatedSubpagePath: '/x' })).toBe('https://hybridcloudworks.com/x');
    expect(getLiveUrl({ curatedSubpagePath: 'x' })).toBe('https://hybridcloudworks.com/x');
  });

  it('is an empty string when the record names nowhere', () => {
    expect(getLiveUrl({})).toBe('');
    expect(getLiveUrl({ curatedSubpagePath: '' })).toBe('');
    expect(getLiveUrl(null)).toBe('');
  });

  it('derives the URL from provider and slug when no field carries one (ADR 0033 §2)', () => {
    // The fallback LivePagesPage alone used to have; now every surface sees
    // the page, because the site serves it at exactly this path.
    expect(getLiveUrl({ 'Cloud Provider': 'Azure', slug: 'landing-zones', type: 'blog' })).toBe(
      'https://hybridcloudworks.com/azure/blog/landing-zones'
    );
    expect(getLiveUrl({ cloudProvider: 'Aws', Slug: 'waf', type: 'framework' })).toBe(
      'https://hybridcloudworks.com/aws/frameworks/waf'
    );
    // An explicit field still wins over the derivation.
    expect(getLiveUrl({ publicUrl: 'https://x/y', cloudProvider: 'Aws', slug: 's' })).toBe(
      'https://x/y'
    );
    // No slug, no URL: a derivation needs both halves.
    expect(getLiveUrl({ cloudProvider: 'Aws', type: 'blog' })).toBe('');
  });

  it('skips a blank field rather than returning it', () => {
    expect(getLiveUrl({ slugPageUrl: '', publishedUrl: B })).toBe(B);
    expect(getLiveUrl({ slugPageUrl: '   ', publishedUrl: B })).toBe(B);
  });

  it('passes over a curated path or a slug that cannot be part of an address', () => {
    expect(getLiveUrl({ curatedSubpagePath: '/azure/blog/two words' })).toBe('');
    expect(
      getLiveUrl({
        curatedSubpagePath: '/two words',
        cloudProvider: 'Azure',
        slug: 'example-piece',
      })
    ).toBe('https://hybridcloudworks.com/azure/blog/example-piece');
    expect(getLiveUrl({ cloudProvider: 'Azure', slug: 'two words' })).toBe('');
  });
});

describe('curatedUrl', () => {
  it('is empty for no path, so a caller can chain it', () => {
    expect(curatedUrl('')).toBe('');
    expect(curatedUrl(null)).toBe('');
    expect(curatedUrl(undefined)).toBe('');
  });

  it('is the page on the site, whether or not the path has its leading slash', () => {
    expect(curatedUrl('/azure/blog/example-piece')).toBe(
      'https://hybridcloudworks.com/azure/blog/example-piece'
    );
    expect(curatedUrl(' azure/blog/example-piece ')).toBe(
      'https://hybridcloudworks.com/azure/blog/example-piece'
    );
  });
});

describe('wholeAddress', () => {
  it('keeps a whole web address, without the spaces around it', () => {
    expect(wholeAddress('https://example.com/a')).toBe('https://example.com/a');
    expect(wholeAddress(' http://example.com/a\n')).toBe('http://example.com/a');
    expect(wholeAddress('HTTPS://example.com/A')).toBe('HTTPS://example.com/A');
  });

  it('is empty for anything else', () => {
    for (const value of [
      '',
      '   ',
      '/azure/blog/example-piece',
      'example.com/a',
      'ftp://example.com/a',
      'mailto:someone@example.com',
      'https://',
      'https://example.com/a b',
      'https://exa mple.com',
      'http://[',
      42,
      null,
      undefined,
      { href: 'https://example.com/a' },
    ]) {
      expect(wholeAddress(value), String(value)).toBe('');
    }
  });
});

describe('LIVE_URL_FIELDS', () => {
  it('is frozen, because the order is the rule', () => {
    expect(Object.isFrozen(LIVE_URL_FIELDS)).toBe(true);
  });
});
