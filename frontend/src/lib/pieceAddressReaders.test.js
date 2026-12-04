/**
 * The browser's readers of a live piece's address that kept their own way
 * until #1991, now on the one rule (getLiveUrl, held to the server's
 * pieceAddress by pieceAddressMirror.test.js): the public landing panel's
 * card link (hooks/useProviderLandingContent.js), the editor's
 * "destination" (features/editor/hooks/editorDocModel.js) and the Social
 * Hub's chosen piece (components/admin/social/socialView.js).
 *
 * Each earlier rule is kept below, as it was, to compare against: the
 * landing panel is on the public site, so what a visitor's card links to is
 * shown not to change for a piece whose fields are well kept, and to change
 * only in the cases #1991 names.
 */
import { describe, it, expect } from 'vitest';
import { getContentPublicPath } from '@/lib/contentModel';
import { SITE_ORIGIN, getLiveUrl } from '@/lib/livePages';
import { getDestinationUrl } from '@/features/editor/hooks/editorDocModel';
import { getSelectedContentUrl } from '@/components/admin/social/socialView';

const PIECE = `${SITE_ORIGIN}/azure/blog/example-piece`;

/** The landing panel's card link before #1991 (useProviderLandingContent.js getPublicUrl). */
function landingUrlBefore1991(doc = {}) {
  const explicit = ['slugPageUrl', 'publishedUrl', 'blogUrl', 'publicUrl'].reduce(
    (found, field) => found || doc[field],
    undefined
  );
  if (explicit) return explicit;
  if (doc.curatedSubpagePath) {
    const path = String(doc.curatedSubpagePath);
    return `${SITE_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
  }
  const publicPath = getContentPublicPath(doc);
  return publicPath ? `${SITE_ORIGIN}${publicPath}` : '';
}

/** The Social Hub's chosen piece before #1991 (socialView.js getSelectedContentUrl). */
function socialUrlBefore1991(doc) {
  const path = doc.curatedSubpagePath || doc.slugPageUrl || '';
  return path ? `${SITE_ORIGIN}${path}` : '';
}

/** Pieces as a publish writes them, and as older publishes left them. */
const WELL_KEPT = [
  {
    slugPageUrl: PIECE,
    publishedUrl: PIECE,
    publicUrl: PIECE,
    curatedSubpagePath: '/azure/blog/example-piece',
  },
  { publishedUrl: PIECE },
  { blogUrl: PIECE },
  { curatedSubpagePath: '/azure/blog/example-piece' },
  { curatedSubpagePath: 'azure/blog/example-piece' },
  { cloudProvider: 'Azure', slug: 'example-piece', type: 'blog' },
  { 'Cloud Provider': 'Amazon Web Services', slug: 'example-piece', publishTarget: 'framework' },
  {},
];

describe('the public landing panel links each card to the same page as before (#1991)', () => {
  it.each(WELL_KEPT)('a well-kept piece: %o', (piece) => {
    expect(getLiveUrl(piece)).toBe(landingUrlBefore1991(piece));
  });

  it('changes only where the earlier link went nowhere a route serves', () => {
    // A stored value that is not an address went straight into the link.
    expect(landingUrlBefore1991({ slugPageUrl: 'not an address' })).toBe('not an address');
    expect(getLiveUrl({ slugPageUrl: 'not an address' })).toBe('');
    // A path stored in an address field was handed on as a relative link.
    expect(landingUrlBefore1991({ slugPageUrl: '/azure/blog/example-piece' })).toBe(
      '/azure/blog/example-piece'
    );
    expect(getLiveUrl({ slugPageUrl: '/azure/blog/example-piece' })).toBe(PIECE);
    // A curated path holding a whole address was joined to the site.
    expect(landingUrlBefore1991({ curatedSubpagePath: PIECE })).toBe(`${SITE_ORIGIN}/${PIECE}`);
    expect(getLiveUrl({ curatedSubpagePath: PIECE })).toBe(PIECE);
    // A provider the site has no pages for gave an address no route serves.
    const offList = { provider: 'Example Cloud', slug: 'example-slug' };
    expect(landingUrlBefore1991(offList)).toBe(`${SITE_ORIGIN}/examplecloud/blog/example-slug`);
    expect(getLiveUrl(offList)).toBe('');
  });
});

describe('the editor’s destination is the one rule (#1991)', () => {
  it.each(WELL_KEPT)('%o', (piece) => {
    expect(getDestinationUrl(piece)).toBe(getLiveUrl(piece) || null);
  });

  it('puts a news piece under blog, where the publish step files it', () => {
    const news = { cloudProvider: 'Azure', slug: 'example-news', publishTarget: 'news' };
    expect(getDestinationUrl(news)).toBe(`${SITE_ORIGIN}/azure/blog/example-news`);
    expect(getDestinationUrl({ ...news, publishTarget: 'rss' })).toBe(
      `${SITE_ORIGIN}/azure/blog/example-news`
    );
  });

  it('reads the curated path, which it used to skip', () => {
    expect(getDestinationUrl({ curatedSubpagePath: '/azure/blog/example-piece' })).toBe(PIECE);
  });

  it('is null for a piece with no address', () => {
    expect(getDestinationUrl({})).toBe(null);
    expect(getDestinationUrl({ provider: 'Example Cloud', slug: 'x' })).toBe(null);
  });
});

describe('the Social Hub’s chosen piece is the one rule (#1991)', () => {
  it.each(WELL_KEPT)('%o', (piece) => {
    expect(getSelectedContentUrl(piece)).toBe(getLiveUrl(piece));
  });

  it('never joins the site to a slugPageUrl that already holds a whole address', () => {
    expect(socialUrlBefore1991({ slugPageUrl: PIECE })).toBe(`${SITE_ORIGIN}${PIECE}`);
    expect(getSelectedContentUrl({ slugPageUrl: PIECE })).toBe(PIECE);
  });

  it('is empty when nothing is chosen', () => {
    expect(getSelectedContentUrl(null)).toBe('');
    expect(getSelectedContentUrl(undefined)).toBe('');
  });
});
