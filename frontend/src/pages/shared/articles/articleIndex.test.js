// @vitest-environment node
/**
 * The Articles page's list: which articles have a page to open, their order,
 * and how one becomes a row. Every article here is made up.
 */
import { describe, expect, it } from 'vitest';
import { articleProviders, listedArticles, toArticleRow } from './articleIndex';

const post = (over) => ({
  id: over.slug,
  title: `Example ${over.slug}`,
  description: 'A made-up summary.',
  date: '1/1/2026',
  publishedMs: 0,
  category: 'General',
  imageUrl: '',
  ...over,
});

describe('listedArticles', () => {
  it('puts the newest first, whatever order they arrive in', () => {
    const articles = listedArticles([
      post({ slug: 'older', provider: 'aws', publishedMs: 1000 }),
      post({ slug: 'newest', provider: 'azure', publishedMs: 3000 }),
      post({ slug: 'middle', provider: 'gcp', publishedMs: 2000 }),
    ]);
    expect(articles.map((article) => article.path)).toEqual([
      '/azure/blog/newest',
      '/gcp/blog/middle',
      '/aws/blog/older',
    ]);
  });

  it('leaves out an article with no page to open, and shows an address once', () => {
    const articles = listedArticles([
      post({ slug: 'kept', provider: 'aws', publishedMs: 2 }),
      post({ slug: 'kept', provider: 'aws', publishedMs: 1 }),
      post({ slug: '', provider: 'aws' }),
      post({ slug: 'no-provider', provider: '' }),
      post({ slug: 'unknown', provider: 'examplecloud' }),
    ]);
    expect(articles.map((article) => article.path)).toEqual(['/aws/blog/kept']);
    expect(listedArticles(null)).toEqual([]);
  });
});

describe('articleProviders', () => {
  it('names the providers that have an article, in the site’s one order', () => {
    const articles = listedArticles([
      post({ slug: 'a', provider: 'docker' }),
      post({ slug: 'b', provider: 'azure' }),
      post({ slug: 'c', provider: 'gcp' }),
    ]);
    expect(articleProviders(articles)).toEqual([
      { value: 'azure', label: 'Azure' },
      { value: 'gcp', label: 'Google Cloud' },
      { value: 'docker', label: 'Docker' },
    ]);
  });
});

describe('toArticleRow', () => {
  it('uses the article’s own title, summary and date, and writes none of its own', () => {
    const [article] = listedArticles([
      post({ slug: 'one', provider: 'gcp', publishedMs: Date.UTC(2026, 0, 2), description: '' }),
    ]);
    expect(toArticleRow(article)).toEqual({
      key: '/gcp/blog/one',
      to: '/gcp/blog/one',
      title: 'Example one',
      text: '',
      note: 'Google Cloud',
      // From the time it was published, in one locale and time zone.
      date: 'Jan 2, 2026',
      dateTime: '2026-01-02T00:00:00.000Z',
      cover: { src: '', provider: 'gcp', category: 'General' },
    });
  });

  it('gives no machine date to an article with none', () => {
    const [article] = listedArticles([post({ slug: 'undated', provider: 'aws' })]);
    expect(toArticleRow(article).dateTime).toBeUndefined();
    expect(toArticleRow(article).date).toBe('');
  });
});
