/**
 * TypedReviewList — the Frameworks and Coder Corner hubs' list: one content
 * type, a status filter, approve / reject / restore per row (ADR 0033 §2).
 *
 * The two pages were the same 250-430 lines twice, each with its own copy of
 * the transitions and a `published_blog` filter that matched nothing. This is
 * the one copy: the list fetch, the status chips, the confirm modal and the
 * shared transitions hook. Each hub keeps its own card (`renderCard`) and its
 * own words (`help`, `nouns`); the title is the registry's label for the route.
 *
 * Statuses are the canonical ones. "Needs review" is draft + ingested +
 * inspected + in_review, the same set the queue and the dashboard count
 * (content-status.js REVIEW_DECISION_STATUSES), so neither a draft nor an
 * item sent to review hides from these hubs; "Ready / Published" is approved,
 * forge_ready and published — the statuses that are actually stored.
 */
import React, { useCallback, useEffect, useId, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Filter, Loader2, RefreshCw } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import PageHeader from '@/components/admin/shared/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { useAuthReady } from '@/hooks/useAuthReady';
import { getJSON } from '@/lib/api';
import { byNewest } from '@/lib/dateUtils';
import { useContentTransitions } from '@/pages/admin/queue/useContentTransitions';

/** Chip label by `status=` value, in the order the chips are shown. */
const TYPED_STATUS_LABELS = {
  needs_review: 'Needs review',
  in_review: 'In review',
  editing: 'Editing',
  approved: 'Approved',
  needs_rework: 'Needs rework',
  'approved,forge_ready,published': 'Ready / Published',
  rejected: 'Rejected',
};

export const TYPED_STATUS_FILTERS = Object.freeze(
  Object.entries(TYPED_STATUS_LABELS).map(([value, label]) => ({ value, label }))
);

/** The `status=` the list route gets for a chip. */
export function statusParamFor(statusFilter) {
  return statusFilter === 'needs_review' ? 'draft,ingested,inspected,in_review' : statusFilter;
}

/** May a row in this filter be approved? Rejected and live rows cannot. */
export function canApproveIn(statusFilter) {
  return ['needs_review', 'in_review', 'inspected', 'editing', 'needs_rework'].includes(
    statusFilter
  );
}

/** May a row in this filter be rejected? Not from Rejected, not a live page. */
export function canRejectIn(statusFilter, item) {
  return statusFilter !== 'rejected' && !item?.Live && !String(statusFilter).includes('published');
}

const sortByDate = byNewest('fetchedAt', 'createdAt');

export async function fetchTypedContent(type, statusFilter, search = '') {
  const params = new URLSearchParams({
    type,
    status: statusParamFor(statusFilter),
    limit: '200',
  });
  if (search) params.set('search', search);
  const res = await getJSON(`cms/content?${params.toString()}`);
  return (res.items || []).sort(sortByDate);
}

function ArticleSearch({ query, setQuery, setSearch, reload }) {
  // The search box names the line under the buttons as its description.
  const hintId = useId();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setSearch(query.trim());
      }}
    >
      {/* Starts 16rem wide, so on a phone the two buttons go on the line
          under it; beside it they left the box a few letters wide. */}
      <label className="min-w-0 flex-[1_1_16rem] space-y-2 text-base">
        Search article titles and summaries
        <Input
          aria-label="Search article titles and summaries"
          aria-describedby={hintId}
          minLength={2}
          maxLength={100}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search across the selected status"
        />
      </label>
      <Button type="submit">Search articles</Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setQuery('');
          setSearch('');
          reload();
        }}
      >
        Refresh / clear
      </Button>
      <p id={hintId} className="mb-0 w-full text-sm text-muted-foreground">
        Showing up to 200 articles in this status. Search looks through all of them.
      </p>
    </form>
  );
}

function ListState({ loading, loadError, empty, nouns, reload, search }) {
  if (loading)
    return (
      <div className="flex items-center justify-center py-12" role="status" aria-live="polite">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <span className="sr-only">Loading {nouns.plural}…</span>
      </div>
    );
  if (loadError)
    return (
      <EmptyState
        variant="error"
        title={`Could not load ${nouns.plural}`}
        description={loadError}
        onRetry={reload}
      />
    );
  if (empty)
    return (
      <EmptyState
        variant="filtered"
        title={
          search ? `No ${nouns.plural} match this search` : `No ${nouns.plural} in this status`
        }
        description={
          search
            ? 'Try another title or summary, or use Refresh / clear to see this status again.'
            : `${nouns.plural[0].toUpperCase()}${nouns.plural.slice(1)} arrive from Submit URLs with the matching content type and from the Review queue. Try another status.`
        }
      />
    );
  return null;
}

/**
 * @param {{
 *   type: 'framework' | 'coder_corner',
 *   icon: React.ComponentType, help: string[],
 *   nouns: { singular: string, plural: string },
 *   renderCard: (props: {
 *     item, statusFilter, isLoading, itemError, navigate,
 *     handleApprove, handleReject, handleRestore,
 *   }) => React.ReactNode,
 * }} props
 */
export default function TypedReviewList({
  type,
  help,
  nouns,
  renderCard,
  showHeader = true,
  enableSearch = false,
  // A Page's own action beside Refresh (the Frameworks page's "New framework").
  headerActions = null,
}) {
  const navigate = useNavigate();
  const { authReady } = useAuthReady();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'needs_review');
  const [confirmTarget, setConfirmTarget] = useState(null);

  const transitions = useContentTransitions({
    onTransitioned: (contentId) => setItems((prev) => prev.filter((item) => item.id !== contentId)),
  });

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await fetchTypedContent(type, statusFilter, search);
        if (!cancelled) setItems(data);
      } catch (err) {
        console.error(`Error loading ${nouns.plural}:`, err);
        if (!cancelled) setLoadError(err.message || `Failed to load ${nouns.plural}.`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, statusFilter, type, nouns.plural, reloadKey, search]);

  useEffect(() => {
    const next = new URLSearchParams();
    next.set('status', statusFilter);
    setSearchParams(next, { replace: true });
  }, [statusFilter, setSearchParams]);

  const handleApprove = (contentId) =>
    transitions.approve(items.find((item) => item.id === contentId) || contentId, {
      reviewNotes: `Approved in ${nouns.plural} queue`,
    });
  const handleReject = (contentId) => setConfirmTarget({ type: 'reject', id: contentId });
  const handleRestore = (contentId) => setConfirmTarget({ type: 'restore', id: contentId });

  const handleConfirm = useCallback(async () => {
    const target = confirmTarget;
    setConfirmTarget(null);
    if (!target) return;
    if (target.type === 'reject') {
      await transitions.reject(target.id, { reviewNotes: `Rejected from ${nouns.plural} queue` });
    } else if (target.type === 'restore') {
      await transitions.restore(target.id, { reviewNotes: 'Restored from rejected' });
    }
  }, [confirmTarget, transitions, nouns.plural]);

  const reload = () => setReloadKey((n) => n + 1);

  return (
    // 24px under the Page's title, 16px between the cards under it. No width
    // of its own: the list fills the Page's column like its neighbours.
    <div className="space-y-6">
      {showHeader && (
        <PageHeader
          help={help}
          actions={
            <>
              {headerActions}
              <Button variant="outline" size="sm" onClick={reload} className="gap-1">
                <RefreshCw className="h-4 w-4" /> Refresh
              </Button>
            </>
          }
        />
      )}

      <div className="space-y-4">
        <Card>
          <CardHeading
            icon={Filter}
            iconClassName="h-4 w-4"
            title="Filter by status"
            titleClassName="text-sm"
          />
          <CardContent>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Status filter">
              {TYPED_STATUS_FILTERS.map(({ value, label }) => (
                <Button
                  key={value}
                  variant={statusFilter === value ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>

        {enableSearch && (
          <ArticleSearch query={query} setQuery={setQuery} setSearch={setSearch} reload={reload} />
        )}

        <ListState
          loading={loading}
          loadError={loadError}
          search={search}
          empty={items.length === 0}
          nouns={nouns}
          reload={reload}
        />
        {!loading && !loadError && items.length > 0 && (
          <div className="space-y-4">
            {items.map((item) =>
              renderCard({
                item,
                statusFilter,
                isLoading: transitions.loading[item.id],
                itemError: transitions.errors[item.id],
                navigate,
                handleApprove,
                handleReject,
                handleRestore,
              })
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.type === 'reject'
            ? `Reject this ${nouns.singular}?`
            : `Restore this ${nouns.singular}?`
        }
        description={
          confirmTarget?.type === 'reject'
            ? 'You can bring back what you reject for about eight days. After that it is deleted for good.'
            : 'This returns it to the review queue as Inspected.'
        }
        confirmLabel={confirmTarget?.type === 'reject' ? 'Reject' : 'Restore'}
        destructive={confirmTarget?.type === 'reject'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
