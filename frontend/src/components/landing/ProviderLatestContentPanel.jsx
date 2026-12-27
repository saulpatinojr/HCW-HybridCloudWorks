import React from 'react';
import { useProviderLandingContent } from '@/hooks/useProviderLandingContent';
import ArticleList from '@/components/shared/ArticleList';

/** The latest things published for a provider, newest first, each a way in. */
export default function ProviderLatestContentPanel({ provider }) {
  const { items, loading } = useProviderLandingContent(provider);

  if (loading || items.length === 0) {
    return (
      <p className="rounded-xl border bg-card px-6 py-8 text-ink-2" role="status">
        {loading ? 'Loading the latest content…' : 'No live provider content found yet.'}
      </p>
    );
  }

  return (
    <ArticleList
      items={items.slice(0, 8).map((item) => ({
        key: item.publicUrl,
        href: item.publicUrl,
        title: item.title,
        text: item.summary || 'Newly published on Hybrid Cloud Works.',
        note: item.contentTypeLabel,
        date: item.dateLabel,
        cover: { src: item.imageUrl, provider, category: item.category },
      }))}
    />
  );
}
