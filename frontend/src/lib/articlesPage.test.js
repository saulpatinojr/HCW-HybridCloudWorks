// @vitest-environment node
/**
 * The rows the build hands the Articles page: one for each article page the
 * manifest names, and nothing of the article but what a row shows. Every
 * article here is made up.
 */
import { describe, expect, it } from 'vitest';
import { seedFor, seedKeyFor, readArticlesSeed } from '../../scripts/prerender-routes.mjs';
import { routes } from '../../scripts/prerender-entry.jsx';
import { ARTICLES_BUILT_KEY, builtArticleRows, hasBuiltArticles } from './articlesPage';

const MANIFEST = {
  routes: [
    '/azure/blog/example-one',
    '/aws/blog/example-two',
    '/azure/architecture-designs/example-design',
    '/gcp/blog/example-without-data',
  ],
  data: {
    'article:example-one': {
      Title: 'Example one',
      Summary: 'A made-up summary.',
      'Published At': '2026-01-05T00:00:00.000Z',
      'Cloud Provider': 'Example Cloud',
      content: 'The whole text of the article, which a row does not show.',
      Content: 'The whole text again.',
      category: 'Example',
      contentImageUrl: 'https://example.com/cover.png',
      type: 'blog',
    },
    'article:example-two': { title: 'Example two' },
    'architecture:example-design': { title: 'Example design' },
  },
};

describe('builtArticleRows', () => {
  it('gives one row for each article page, under the provider in its address', () => {
    expect(builtArticleRows(MANIFEST)).toEqual([
      {
        id: 'example-one',
        slug: 'example-one',
        cloudProvider: 'azure',
        title: 'Example one',
        summary: 'A made-up summary.',
        publishedAt: '2026-01-05T00:00:00.000Z',
        category: 'Example',
        type: 'blog',
      },
      {
        id: 'example-two',
        slug: 'example-two',
        cloudProvider: 'aws',
        title: 'Example two',
        summary: '',
        publishedAt: '',
        category: '',
        type: '',
      },
    ]);
  });

  it('keeps the article’s text and its cover picture out of the page', () => {
    expect(JSON.stringify(builtArticleRows(MANIFEST))).not.toContain('whole text');
    expect(JSON.stringify(builtArticleRows(MANIFEST))).not.toContain('cover.png');
  });

  it('answers nothing for a manifest that is missing or names no article', () => {
    expect(builtArticleRows(null)).toEqual([]);
    expect(builtArticleRows({ routes: ['/azure/architecture-designs/x'], data: {} })).toEqual([]);
  });
});

describe('the Articles page in the build', () => {
  it('is handed its rows under the key the page reads', () => {
    expect(seedKeyFor('/articles')).toBe(ARTICLES_BUILT_KEY);
    const fileSeeds = readArticlesSeed(MANIFEST);
    expect(seedFor(MANIFEST, '/articles', fileSeeds)).toEqual({
      [ARTICLES_BUILT_KEY]: builtArticleRows(MANIFEST),
    });
    expect(readArticlesSeed({ routes: [], data: {} })).toBeNull();
  });

  it('is built while the manifest names an article, and with no manifest at all', () => {
    expect(hasBuiltArticles(MANIFEST)).toBe(true);
    expect(routes(MANIFEST)).toContain('/articles');
    expect(routes()).toContain('/articles');
  });

  it('is not built from a manifest that names no article, which would be a page that only says loading', () => {
    const none = { routes: ['/azure/architecture-designs/example-design'], data: {} };
    expect(hasBuiltArticles(none)).toBe(false);
    expect(routes(none)).not.toContain('/articles');
  });
});
