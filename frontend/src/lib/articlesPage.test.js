// @vitest-environment node
/**
 * The rows the build hands the Articles page: one for each article page the
 * manifest names, and nothing of the article but what a row shows. Every
 * article here is made up.
 */
import { describe, expect, it } from 'vitest';
import { seedFor, seedKeyFor, readArticlesSeed } from '../../scripts/prerender-routes.mjs';
import { routes } from '../../scripts/prerender-entry.jsx';
import {
  ARTICLES_BUILT_KEY,
  BUILT_SUMMARY_CHARS,
  builtArticleRows,
  builtSummary,
  hasBuiltArticles,
} from './articlesPage';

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

describe('builtSummary', () => {
  it('keeps a short summary whole, with its spaces tidied', () => {
    expect(builtSummary('  A made-up\n summary. ')).toBe('A made-up summary.');
    expect(builtSummary('')).toBe('');
    expect(builtSummary(undefined)).toBe('');
  });

  it('cuts a long one at a word, with an ellipsis only when it was cut', () => {
    const long = Array.from({ length: 200 }, (_, n) => `word${n}`).join(' ');
    const cut = builtSummary(long);
    expect(cut.length).toBeLessThanOrEqual(BUILT_SUMMARY_CHARS + 1);
    expect(cut.endsWith('…')).toBe(true);
    expect(long.startsWith(cut.slice(0, -1))).toBe(true);
    // The last word kept is a whole word of the summary.
    expect(long.split(' ')).toContain(cut.slice(0, -1).split(' ').at(-1));
    const exact = 'a'.repeat(BUILT_SUMMARY_CHARS);
    expect(builtSummary(exact)).toBe(exact);
  });

  it('is what a built row carries', () => {
    const long = Array.from({ length: 200 }, (_, n) => `word${n}`).join(' ');
    const [row] = builtArticleRows({
      routes: ['/azure/blog/example-long'],
      data: { 'article:example-long': { title: 'Example long', summary: long } },
    });
    expect(row.summary).toBe(builtSummary(long));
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

  it('is built while the manifest names an article with a title', () => {
    expect(hasBuiltArticles(MANIFEST)).toBe(true);
    expect(routes(MANIFEST)).toContain('/articles');
  });

  it('is not built with no manifest, and the rest of the build goes on', () => {
    expect(hasBuiltArticles(null)).toBe(false);
    expect(readArticlesSeed(null)).toBeNull();
    const built = routes();
    expect(built).not.toContain('/articles');
    expect(built).toContain('/designs');
    expect(built.length).toBeGreaterThan(50);
  });

  it('is not built from a manifest whose article pages have no titled entry', () => {
    const untitled = {
      routes: ['/azure/blog/example-untitled', '/aws/blog/example-missing'],
      data: { 'article:example-untitled': { summary: 'A made-up summary with no title.' } },
    };
    expect(builtArticleRows(untitled)).toEqual([]);
    expect(hasBuiltArticles(untitled)).toBe(false);
    expect(readArticlesSeed(untitled)).toBeNull();
    const built = routes(untitled);
    expect(built).not.toContain('/articles');
    // The article pages themselves are still listed: only the list page waits.
    expect(built).toContain('/azure/blog/example-untitled');
  });

  it('is not built from a manifest that names no article, which would be a page that only says loading', () => {
    const none = { routes: ['/azure/architecture-designs/example-design'], data: {} };
    expect(hasBuiltArticles(none)).toBe(false);
    expect(routes(none)).not.toContain('/articles');
  });
});
