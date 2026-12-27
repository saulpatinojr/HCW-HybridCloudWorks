import React from 'react';
import { safeUrl } from '@/lib/safeUrl';
import { firstField } from '@/components/shared/firstField';

function formatRelativeTime(dateString) {
  if (!dateString) return '';

  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

function extractFeedName(item) {
  return firstField(item, ['feedName', 'source', 'Source Feed', 'author'], 'RSS Feed');
}

function extractCategory(item) {
  return item.category || 'Update';
}

function extractTitle(item) {
  return item.title || item.Title || '';
}

function extractSummary(item) {
  return item.summary || item.description || item.Summary || '';
}

function extractLink(item) {
  return firstField(item, ['link', 'url', 'sourceUrl', 'CD Url'], '#');
}

// Its own component, so one new item does not draw the whole list again.
const FeedItem = React.memo(({ item }) => {
  const summary = extractSummary(item);
  const facts = [
    extractFeedName(item),
    extractCategory(item),
    formatRelativeTime(item.pubDate || item['Published At']),
  ].filter(Boolean);
  return (
    <li className="border-b last:border-b-0">
      <a
        href={safeUrl(extractLink(item))}
        target="_blank"
        rel="noopener noreferrer"
        className="group block px-6 py-4 text-ink no-underline hover:bg-low"
      >
        <h3 className="m-0 line-clamp-3 text-base font-semibold text-ink group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
          {extractTitle(item)}
        </h3>
        {summary && <p className="mt-1 mb-0 line-clamp-2 text-ink-2">{summary}</p>}
        <p className="mt-2 mb-0 text-ink-2">{facts.join(', ')}</p>
      </a>
    </li>
  );
});

FeedItem.displayName = 'FeedItem';

function FeedSkeleton() {
  return (
    <div className="animate-pulse rounded-xl border bg-card">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="space-y-3 border-b px-6 py-4 last:border-b-0">
          <div className="h-4 w-full rounded-sm bg-mid" />
          <div className="h-3 w-1/3 rounded-sm bg-mid" />
        </div>
      ))}
    </div>
  );
}

export default function RssFeedTimeline({ items = [], loading = false }) {
  const displayItems = items.slice(0, 24);

  if (loading) return <FeedSkeleton />;

  if (displayItems.length === 0) {
    return (
      <p className="m-0 rounded-xl bg-low px-6 py-8 text-ink-2">Nothing in the feeds right now.</p>
    );
  }

  return (
    <ul className="m-0 list-none overflow-hidden rounded-xl border bg-card p-0">
      {displayItems.map((item, index) => (
        <FeedItem key={item.id || `${item.title}-${index}`} item={item} />
      ))}
    </ul>
  );
}
