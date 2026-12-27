import React from 'react';
import ArticleList from '@/components/shared/ArticleList';
import { PROVIDER_GUIDE } from './providerGuide';

/**
 * The home page's latest published articles (2026-09-29). This replaced ten
 * hard-coded sample headlines, stamped "2 HRS AGO" and "3 DAYS AGO" whatever
 * the day, that no page on the site carried.
 *
 * The items are the published content the blog pages read. HomePage fetches
 * them once, because the article count in its hero comes from the same
 * response, and hands the result down; `toLatestItems` in homeContent.js
 * shapes each one. Nothing is pre-rendered into this list: the build has no
 * fresher copy of the site's articles than the browser does, and a list
 * frozen at build time would go on calling itself the latest.
 */

const PROVIDER_LABELS = Object.fromEntries(
  PROVIDER_GUIDE.map((entry) => [entry.provider, entry.label])
);

/**
 * @param {object} props
 * @param {ReturnType<import('./homeContent').toLatestItems>} props.items
 * @param {boolean} props.loading
 * @param {Error|null} props.error
 */
export default function LatestArticles({ items, loading, error }) {
  if (items.length === 0) {
    let state = 'Nothing has been published yet. New articles will appear here as they go live.';
    if (loading) state = 'Loading the latest articles…';
    else if (error) {
      state = 'The latest articles could not be loaded just now. Please try again in a moment.';
    }
    return (
      <p role="status" className="rounded-xl border bg-card px-6 py-8 text-ink-2">
        {state}
      </p>
    );
  }
  return (
    <div data-testid="latest-articles">
      <ArticleList
        items={items.map((item) => ({
          key: item.path,
          to: item.path,
          title: item.title,
          text: item.summary,
          note: [PROVIDER_LABELS[item.provider], item.typeLabel].filter(Boolean).join(', '),
          date: item.publishedLabel,
          dateTime: item.publishedIso,
          cover: { src: item.imageUrl, provider: item.provider, category: item.category },
        }))}
      />
    </div>
  );
}
