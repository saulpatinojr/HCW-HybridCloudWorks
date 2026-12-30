/**
 * The published articles as one list, for the Articles page (`/articles`).
 *
 * The articles are the ones the provider blog pages read (`useBlogData`
 * with no provider). Nothing here writes a word about an article: the title,
 * the summary and the date are the article's own.
 */
import { formatPublishedDate } from '@/components/home/homeContent';
import { PROVIDER_IDS, providerLabel } from '@/lib/providerRegistry';
import { isCanonicalProvider } from '@/lib/providers';
import { routes } from '@/lib/routeFactory';

/**
 * The articles that have a page to open, newest first. One with no provider
 * the site serves, or no slug (the last part of its address), has no address
 * and is left out, and an address listed twice is shown once.
 */
export function listedArticles(posts = []) {
  const seen = new Set();
  return [...(posts || [])]
    .filter((post) => post.slug && isCanonicalProvider(post.provider))
    .sort((a, b) => (b.publishedMs || 0) - (a.publishedMs || 0))
    .map((post) => ({ ...post, path: `${routes.blog(post.provider)}/${post.slug}` }))
    .filter((post) => !seen.has(post.path) && seen.add(post.path));
}

/** The providers that have an article in the list, in the site's one order. */
export function articleProviders(articles) {
  const present = new Set(articles.map((article) => article.provider));
  return PROVIDER_IDS.filter((provider) => present.has(provider)).map((provider) => ({
    value: provider,
    label: providerLabel(provider),
  }));
}

/** One article as a row of the shared article list (components/shared/ArticleList). */
export function toArticleRow(article) {
  return {
    key: article.path,
    to: article.path,
    title: article.title,
    text: article.description,
    note: providerLabel(article.provider),
    // The home page's date format: one locale and one time zone, so the page
    // built ahead of time and every visitor's browser print the same day.
    date: formatPublishedDate(article.publishedMs),
    dateTime: article.publishedMs ? new Date(article.publishedMs).toISOString() : undefined,
    cover: { src: article.imageUrl, provider: article.provider, category: article.category },
  };
}
