/**
 * /articles: every published article, across providers, newest first. Each
 * row opens the article's own page under its provider.
 *
 * The list is read in the browser, from the same place the provider blog
 * pages read theirs. The page as built ahead of time holds the articles the
 * build wrote a page for (lib/articlesPage.js), and shows them until the
 * live list has been read.
 * An empty list and a failed read each say so plainly, and they are not the
 * same thing: after a failed read nobody knows whether there are articles.
 *
 * NO `<main>` HERE: the site's layout already wraps every page in one.
 */
import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import ArticleList from '@/components/shared/ArticleList';
import FilterChips from '@/components/shared/FilterChips';
import NoIndex from '@/components/shared/NoIndex';
import PageIntro from '@/components/shared/PageIntro';
import { usePrerenderedData } from '@/hooks/prerenderData';
import { toPublicPosts, useBlogData } from '@/hooks/useBlogData';
import { ARTICLES_BUILT_KEY } from '@/lib/articlesPage';
import { staticRoutes } from '@/lib/routeFactory';
import { articleProviders, listedArticles, toArticleRow } from './articles/articleIndex';

const SITE = 'https://hybridcloudworks.com';

/*
 * WORDS FOR THE OWNER TO REVIEW. The page's name is the menu's; `loading`,
 * `none` and `notRead` are the sentences the home page and the provider blog
 * pages already use for the same three states. The rest are the shortest
 * neutral wording, kept here so they can be replaced in one place.
 */
export const ARTICLES_WORDS = Object.freeze({
  title: 'Articles',
  metaTitle: 'Articles | Hybrid Cloud Works',
  metaDescription: 'Every article on Hybrid Cloud Works, newest first.',
  allProviders: 'All providers',
  providerFilter: 'Provider',
  order: 'Newest first',
  loading: 'Loading the latest articles…',
  none: 'Nothing has been published yet. New articles will appear here as they go live.',
  notRead: 'The articles could not be loaded. Please try again shortly.',
});

const ALL = 'all';

/** Which of its four states the list is in. */
function listStateOf({ loading, error, count }) {
  if (count > 0) return 'articles';
  if (loading) return 'loading';
  return error ? 'failed' : 'empty';
}

const STATE_WORDS = Object.freeze({
  loading: ARTICLES_WORDS.loading,
  failed: ARTICLES_WORDS.notRead,
  empty: ARTICLES_WORDS.none,
});

/** What the page says in place of the list: still reading, could not read, or nothing there. */
function ListState({ state }) {
  return (
    <p
      role={state === 'failed' ? 'alert' : 'status'}
      className="rounded-xl bg-low px-6 py-12 text-ink"
      data-testid={`articles-${state}`}
    >
      {STATE_WORDS[state]}
    </p>
  );
}

export default function ArticlesIndexPage() {
  const [provider, setProvider] = useState(ALL);
  const { posts, loading, error } = useBlogData();
  // The rows the build put in the page (lib/articlesPage.js): shown until the
  // live list has been read, and kept when that read fails or finds nothing.
  // In a page that was not built ahead of time there are none.
  const built = usePrerenderedData(ARTICLES_BUILT_KEY);
  const live = listedArticles(posts);
  const articles = live.length > 0 ? live : listedArticles(toPublicPosts(built || []));
  const providers = articleProviders(articles);
  const shown = articles.filter((article) => provider === ALL || article.provider === provider);
  const state = listStateOf({ loading, error, count: articles.length });

  return (
    <div className="page-shell flex-grow">
      <Helmet>
        <title>{ARTICLES_WORDS.metaTitle}</title>
        <meta name="description" content={ARTICLES_WORDS.metaDescription} />
        <link rel="canonical" href={`${SITE}${staticRoutes.articles}`} />
        <meta property="og:title" content={ARTICLES_WORDS.metaTitle} />
        <meta property="og:description" content={ARTICLES_WORDS.metaDescription} />
      </Helmet>
      {/* An empty list is not worth finding in a search. The tag goes away by
          itself once there is an article. */}
      {state === 'empty' && <NoIndex />}
      <PageIntro title={ARTICLES_WORDS.title} />
      {state !== 'articles' ? (
        <ListState state={state} />
      ) : (
        // The build refuses a page with very little text as one that failed to
        // draw. This mark says there are articles here, so a first article with
        // a short summary builds (scripts/prerender-html.mjs).
        <div data-page="article-list">
          {providers.length > 1 && (
            <FilterChips
              label={ARTICLES_WORDS.providerFilter}
              options={[{ value: ALL, label: ARTICLES_WORDS.allProviders }, ...providers]}
              value={provider}
              onChange={setProvider}
              className="mb-6"
            />
          )}
          <p className="mb-4 text-ink-2">{ARTICLES_WORDS.order}</p>
          <ArticleList items={shown.map(toArticleRow)} />
        </div>
      )}
    </div>
  );
}
