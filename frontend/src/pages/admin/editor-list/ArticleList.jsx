/**
 * The Editor's list: the search and filters, one line for a list that is still
 * loading, could not be read, was cut or is empty, then the rows. What is not
 * live yet comes first.
 */
import React from 'react';
import { Link } from 'react-router';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import FilterChips from '@/components/shared/FilterChips';
import EmptyState from '@/components/admin/shared/EmptyState';
import { Row, Rows } from '@/components/admin/shared/Rows';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import { toDate } from '@/lib/dateUtils';
import { toneClasses } from '@/lib/status';
import { getProviderDisplay, getTypeLabel } from './editorItems';
import LiveItemRow from './LiveItemRow';

const CHANGED = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

/** An article that is not live: its title, what it is, where it stands, and Edit. */
function DraftItemRow({ item }) {
  const provider = getProviderDisplay(item);
  const title = item.Title || item.title || 'Untitled';
  const updatedAt = toDate(item.updatedAt) || toDate(item.blogEditedAt);
  const line = [
    provider === '—' ? '' : provider,
    getTypeLabel(item),
    updatedAt && `changed ${CHANGED.format(updatedAt)}`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Row
      title={title}
      facts={<StatusBadge content={item} />}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to={`/admin/editor/${item.id}`} aria-label={`Edit ${title}`}>
            Edit
          </Link>
        </Button>
      }
    >
      <p className="m-0">{line}</p>
      <TaxonomyChips item={item} className="max-w-full" />
    </Row>
  );
}

const TYPES = Object.freeze([
  { key: 'all', label: 'Every kind' },
  { key: 'blog', label: 'Blogs' },
  { key: 'framework', label: 'Frameworks' },
  { key: 'architecture', label: 'Architecture' },
  { key: 'coder_corner', label: 'Coder Corner' },
  { key: 'news', label: 'News' },
]);

function ListTools({ filter, counts }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-56 flex-1 basis-64 md:max-w-sm">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-2"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search articles"
          value={filter.search}
          onChange={(e) => filter.setSearch(e.target.value)}
          placeholder="Search articles"
          className="site-field pl-12"
        />
      </div>
      <FilterChips
        label="Show"
        value={filter.place}
        onChange={filter.setPlace}
        options={[
          { value: 'all', label: `All ${counts.drafts + counts.live}` },
          { value: 'drafts', label: `Not live yet ${counts.drafts}` },
          { value: 'live', label: `Live ${counts.live}` },
        ]}
      />
      <select
        aria-label="Kind of article"
        className="site-field w-auto"
        value={filter.typeFilter}
        onChange={(e) => filter.setTypeFilter(e.target.value)}
      >
        {TYPES.map(({ key, label }) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Nothing to show: because of the search or a filter, or because there is nothing yet. */
function NoArticles({ filter }) {
  const narrowed =
    Boolean(filter.search.trim()) || filter.typeFilter !== 'all' || filter.place !== 'all';
  if (narrowed) {
    return (
      <EmptyState
        variant="filtered"
        title="No articles match."
        description="Try another word, or show all of them."
      />
    );
  }
  return (
    <EmptyState
      variant="empty"
      title="No articles yet."
      description="Start one, or approve one on the Review queue."
    />
  );
}

/** What the reads came to, above the rows; nothing when they simply worked. */
function ListState({ error, truncatedAt, onRetry }) {
  if (error) {
    return (
      <EmptyState
        variant="error"
        title="Your articles could not be read"
        description={error.message || 'The request failed.'}
        onRetry={onRetry}
      />
    );
  }
  if (!truncatedAt) return null;
  return (
    <p
      role="status"
      className={`mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('warn').box}`}
    >
      Only the first {truncatedAt} of a kind are read. Anything older is not in this list or its
      search.
    </p>
  );
}

/** The rows, or `none` in their place. */
function ArticleRows({ drafts, live, rowActions, none }) {
  if (drafts.length + live.length === 0) return none;
  return (
    <Rows label="Articles">
      {drafts.map((item) => (
        <DraftItemRow key={item.id} item={item} />
      ))}
      {live.map((item) => (
        <LiveItemRow key={item.id} item={item} {...rowActions} />
      ))}
    </Rows>
  );
}

/**
 * @param {object} props
 * @param {Array<object>} props.drafts what is not live yet, already filtered by word and kind
 * @param {Array<object>} props.live what is live, filtered the same way
 * @param {object} props.filter the search, the kind and the half shown, with their setters
 * @param {boolean} props.loading
 * @param {Error | null} props.error
 * @param {number} props.truncatedAt how many the server gave when it cut a list, or 0
 * @param {Function} props.onRetry
 * @param {object} props.rowActions `actionId`, `onUnpublish` and `onArchive` for a live row
 */
export default function ArticleList({
  drafts,
  live,
  filter,
  loading,
  error,
  truncatedAt,
  onRetry,
  rowActions,
}) {
  return (
    <section aria-label="Articles" className="space-y-6">
      <ListTools filter={filter} counts={{ drafts: drafts.length, live: live.length }} />
      {loading ? (
        <p role="status" className="flex items-center gap-2 text-ink-2">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Reading your articles…
        </p>
      ) : (
        <ListState error={error} truncatedAt={truncatedAt} onRetry={onRetry} />
      )}
      {!loading && (
        <ArticleRows
          drafts={filter.place === 'live' ? [] : drafts}
          live={filter.place === 'drafts' ? [] : live}
          rowActions={rowActions}
          none={error ? null : <NoArticles filter={filter} />}
        />
      )}
    </section>
  );
}
