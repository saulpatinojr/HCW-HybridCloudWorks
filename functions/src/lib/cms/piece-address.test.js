/**
 * The one rule for where a live piece is (#1976): which stored field wins,
 * what counts as a whole web address, and the two fallbacks. The browser's
 * copy of the rule is held to this one by
 * frontend/src/lib/pieceAddressMirror.test.js.
 */
import { describe, it, expect } from 'vitest';
import {
  ADDRESS_FIELDS,
  ADDRESS_READS,
  ADDRESS_SELECT,
  PROVIDER_TOKENS,
  SECTION_BY_KIND,
  SITE_ORIGIN,
  canonicalProvider,
  isSiteProvider,
  pieceAddress,
  publicSection,
  siteAddress,
  wholeAddress,
} from './piece-address.js';
import { ADMIN_CONTENT_SNAPSHOT_FIELDS } from '../cms-content.js';

const A = 'https://example.com/a';
const B = 'https://example.com/b';
const C = 'https://example.com/c';
const D = 'https://example.com/d';

describe('wholeAddress', () => {
  it('keeps a whole web address, without the spaces around it', () => {
    expect(wholeAddress(A)).toBe(A);
    expect(wholeAddress(` ${A}\n`)).toBe(A);
    expect(wholeAddress('http://example.com/a')).toBe('http://example.com/a');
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
      'javascript:alert(1)',
      'https://',
      'https://example.com/a b',
      'https://exa mple.com',
      'http://[',
      42,
      null,
      undefined,
      ['https://example.com/a'],
      { href: 'https://example.com/a' },
    ]) {
      expect(wholeAddress(value), String(value)).toBe('');
    }
  });
});

describe('siteAddress', () => {
  it('is the page on the site, whether or not the path has its leading slash', () => {
    expect(siteAddress('/azure/blog/example-piece')).toBe(`${SITE_ORIGIN}/azure/blog/example-piece`);
    expect(siteAddress('azure/blog/example-piece')).toBe(`${SITE_ORIGIN}/azure/blog/example-piece`);
    expect(siteAddress('  /azure/blog/example-piece ')).toBe(`${SITE_ORIGIN}/azure/blog/example-piece`);
  });

  it('is empty for no path, and for a path that cannot be part of an address', () => {
    for (const path of ['', '   ', null, undefined, 0, false, '/azure/blog/two words']) {
      expect(siteAddress(path), String(path)).toBe('');
    }
  });
});

describe('pieceAddress', () => {
  it('trusts the four address fields in their order', () => {
    expect(ADDRESS_FIELDS).toEqual(['slugPageUrl', 'publishedUrl', 'blogUrl', 'publicUrl']);
    expect(pieceAddress({ slugPageUrl: A, publishedUrl: B, blogUrl: C, publicUrl: D })).toBe(A);
    expect(pieceAddress({ publishedUrl: B, blogUrl: C, publicUrl: D })).toBe(B);
    expect(pieceAddress({ blogUrl: C, publicUrl: D })).toBe(C);
    expect(pieceAddress({ publicUrl: D })).toBe(D);
  });

  it('passes over a field that is empty or does not hold a whole web address', () => {
    expect(pieceAddress({ slugPageUrl: '', publishedUrl: B })).toBe(B);
    expect(pieceAddress({ slugPageUrl: '   ', publishedUrl: B })).toBe(B);
    expect(pieceAddress({ slugPageUrl: 'see the notes', publishedUrl: B })).toBe(B);
    expect(pieceAddress({ slugPageUrl: 42, publishedUrl: { href: A }, blogUrl: C })).toBe(C);
    expect(pieceAddress({ slugPageUrl: 'https://example.com/a b', publicUrl: D })).toBe(D);
    expect(pieceAddress({ slugPageUrl: `  ${A} ` })).toBe(A);
  });

  it('reads a path on the site in an address field as that page on the site', () => {
    expect(pieceAddress({ slugPageUrl: '/azure/blog/example-piece', publishedUrl: B })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-piece`
    );
    // Two slashes start an address on another site, not a path on this one.
    expect(pieceAddress({ slugPageUrl: '//example.com/a', publishedUrl: B })).toBe(B);
  });

  it('falls back to the curated path, then to the path the provider, kind and slug give', () => {
    const named = { cloudProvider: 'Azure', slug: 'example-slug', type: 'blog' };
    expect(pieceAddress({ ...named, curatedSubpagePath: '/azure/blog/example-curated' })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-curated`
    );
    expect(pieceAddress({ ...named, curatedSubpagePath: 'azure/blog/example-curated' })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-curated`
    );
    expect(pieceAddress(named)).toBe(`${SITE_ORIGIN}/azure/blog/example-slug`);
    // A stored address still wins over both.
    expect(pieceAddress({ ...named, curatedSubpagePath: '/x', publicUrl: D })).toBe(D);
    // A curated path that cannot be part of an address is passed over too.
    expect(pieceAddress({ ...named, curatedSubpagePath: '/two words' })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-slug`
    );
  });

  it('builds the last fallback from either spelling of the provider and the slug, under the kind’s section', () => {
    expect(pieceAddress({ 'Cloud Provider': 'Microsoft Azure', Slug: 'example-slug' })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-slug`
    );
    expect(pieceAddress({ provider: 'Amazon Web Services', slug: 'example-slug', type: 'framework' })).toBe(
      `${SITE_ORIGIN}/aws/frameworks/example-slug`
    );
    expect(pieceAddress({ cloudProvider: 'gcp', slug: 'example-slug', publishTarget: 'architecture' })).toBe(
      `${SITE_ORIGIN}/gcp/architecture-designs/example-slug`
    );
    expect(pieceAddress({ cloudProvider: 'github', slug: 'example-slug', contentType: 'coder_corner' })).toBe(
      `${SITE_ORIGIN}/github/code/example-slug`
    );
    expect(pieceAddress({ cloudProvider: 'azure', slug: 'example-slug', type: 'interview' })).toBe(
      `${SITE_ORIGIN}/azure/interviews/example-slug`
    );
    // The older spelling of the provider is read first, as the browser reads it.
    expect(pieceAddress({ 'Cloud Provider': 'aws', cloudProvider: 'azure', slug: 'example-slug' })).toBe(
      `${SITE_ORIGIN}/aws/blog/example-slug`
    );
  });

  it('is empty when the piece names nowhere, and never anything but a whole web address', () => {
    for (const piece of [
      null,
      undefined,
      {},
      { cloudProvider: 'Azure' },
      { slug: 'example-slug' },
      { cloudProvider: 'Azure', slug: 'two words' },
      { publicUrl: 'see the notes' },
      { curatedSubpagePath: '' },
    ]) {
      expect(pieceAddress(piece), JSON.stringify(piece)).toBe('');
    }
  });

  it('gives a piece published today the address the publish wrote', () => {
    // publish-pipeline.js urlFields writes the path and three fields together.
    const address = `${SITE_ORIGIN}/azure/blog/example-piece`;
    const piece = {
      curatedSubpagePath: '/azure/blog/example-piece',
      slugPageUrl: address,
      publishedUrl: address,
      publicUrl: address,
      cloudProvider: 'Azure',
      slug: 'example-piece',
    };
    expect(pieceAddress(piece)).toBe(address);
  });
});

describe('the provider and the section in the last fallback', () => {
  it('reads a provider name by the words inside it, Docker last', () => {
    expect(canonicalProvider('Microsoft Azure')).toBe('azure');
    expect(canonicalProvider('Amazon Web Services')).toBe('aws');
    expect(canonicalProvider('Google Cloud')).toBe('gcp');
    expect(canonicalProvider('Red Hat')).toBe('ansible');
    expect(canonicalProvider('Docker on Azure')).toBe('azure');
    expect(canonicalProvider('Docker')).toBe('docker');
    expect(PROVIDER_TOKENS.at(-1)[0]).toBe('docker');
  });

  it('answers a name it does not know lower-cased and stripped, and nothing for no name', () => {
    expect(canonicalProvider('Example Cloud')).toBe('examplecloud');
    for (const nothing of ['', '  ', null, undefined]) expect(canonicalProvider(nothing)).toBe('');
  });

  it('puts a kind it does not list under blog, and reads the kind from the first field filled in', () => {
    expect(Object.isFrozen(SECTION_BY_KIND)).toBe(true);
    expect(publicSection({ type: 'news' })).toBe('blog');
    expect(publicSection({ type: 'constructor' })).toBe('blog');
    expect(publicSection({})).toBe('blog');
    expect(publicSection({ publishTarget: ' Framework ', type: 'blog' })).toBe('frameworks');
    expect(publicSection({ publishTarget: '', contentType: 'interview', type: 'blog' })).toBe('interviews');
  });
});

describe('the fields the rule reads', () => {
  it('are all in the content list the admin pages read, so the browser’s copy has them too', () => {
    // Live Pages and the Link Hub work the address out from `GET cms/content` rows.
    for (const field of ADDRESS_READS) expect(ADMIN_CONTENT_SNAPSHOT_FIELDS, field).toContain(field);
  });

  it('name each field once', () => {
    expect(new Set(ADDRESS_READS).size).toBe(ADDRESS_READS.length);
    expect(Object.isFrozen(ADDRESS_READS)).toBe(true);
  });

  it('are the only fields the rule reads, and it reads every one of them', () => {
    // Each piece is wrapped so that every field the rule asks it for is noted.
    const asked = new Set();
    const watched = (piece) =>
      new Proxy(piece, {
        get(target, name, receiver) {
          if (typeof name === 'string') asked.add(name);
          return Reflect.get(target, name, receiver);
        },
      });
    // Enough shapes to reach every step, and every spelling a step falls back to.
    const shapes = [
      {},
      { slugPageUrl: A, publishedUrl: B, blogUrl: C, publicUrl: D },
      { slugPageUrl: '/azure/blog/example-piece' },
      { publicUrl: 'see the notes', curatedSubpagePath: '/azure/blog/example-curated' },
      { 'Cloud Provider': 'Azure', slug: 'example-slug', publishTarget: 'framework' },
      { cloudProvider: 'Azure', Slug: 'example-slug', contentType: 'interview' },
      { provider: 'Azure', Slug: 'example-slug', type: 'blog' },
      { provider: 'Azure', slug: 'example-slug' },
      { id: 'piece-1', title: 'Example Piece', body: 'Example words.', Live: true, contentStatus: 'published' },
    ];
    for (const shape of shapes) pieceAddress(watched(shape));
    // A field read here and missing from the list would be missing from the
    // live content query too, and a listed row would then get another answer
    // than the whole record.
    expect([...asked].filter((name) => !ADDRESS_READS.includes(name))).toEqual([]);
    // And the list holds nothing the rule does not read.
    expect(ADDRESS_READS.filter((name) => !asked.has(name))).toEqual([]);
  });
});

describe('a value that is already a whole address is never joined to the site (#1991)', () => {
  const WHOLE_CURATED = `${SITE_ORIGIN}/azure/blog/example-curated`;

  it('takes a curated path that holds a whole address as it is', () => {
    expect(siteAddress(WHOLE_CURATED)).toBe(WHOLE_CURATED);
    expect(siteAddress(`  ${WHOLE_CURATED}  `)).toBe(WHOLE_CURATED);
    expect(pieceAddress({ curatedSubpagePath: WHOLE_CURATED })).toBe(WHOLE_CURATED);
    expect(pieceAddress({ curatedSubpagePath: WHOLE_CURATED })).not.toContain('https://hybridcloudworks.com/https');
  });

  it('passes over a curated value that starts like an address but is not one', () => {
    expect(siteAddress('https://two words')).toBe('');
    expect(
      pieceAddress({ curatedSubpagePath: 'https://', cloudProvider: 'Azure', slug: 's' }),
    ).toBe(`${SITE_ORIGIN}/azure/blog/s`);
  });
});

describe('a provider the site has no pages for gives no address (#1991)', () => {
  it('gives the provider-and-slug step nothing, so the piece has no address', () => {
    expect(isSiteProvider('examplecloud')).toBe(false);
    expect(pieceAddress({ provider: 'Example Cloud', slug: 'example-slug' })).toBe('');
    // A stored address or a curated path is still read.
    expect(
      pieceAddress({ provider: 'Example Cloud', slug: 'x', curatedSubpagePath: '/x/blog/y' }),
    ).toBe(`${SITE_ORIGIN}/x/blog/y`);
  });

  it('every provider on the list still gives one', () => {
    for (const [provider] of PROVIDER_TOKENS) {
      expect(isSiteProvider(provider), provider).toBe(true);
      expect(pieceAddress({ provider, slug: 'example-slug' })).toBe(
        `${SITE_ORIGIN}/${provider}/blog/example-slug`,
      );
    }
  });
});

describe('ADDRESS_SELECT, the projection of every field the rule reads', () => {
  it('names each of ADDRESS_READS once, bracketed', () => {
    const named = [...ADDRESS_SELECT.matchAll(/c\["([^"]+)"\]/g)].map(([, field]) => field);
    expect(named).toEqual([...ADDRESS_READS]);
  });
});
