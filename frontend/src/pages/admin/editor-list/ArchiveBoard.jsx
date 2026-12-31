/**
 * The Archive board under the Editor list: pages taken off the site, behind
 * a disclosure, with their own search, provider filter and sort. The state
 * is the board's alone, so it lives here rather than on the page (PR #841).
 *
 * TWO WAYS OUT OF THE ARCHIVE, BOTH EXPLICIT (AP-F13, #937). Archiving is the
 * first, reversible step of a delete — Live pages' Archive lands here, with
 * Undo on its toast for ten seconds — so this board is where the second step
 * is taken: Restore to live (`archived → published`, the publisher's edge,
 * audited by the server) or Delete permanently, the one action with no way
 * back, behind the confirm dialog and the `deleteContentItem` RPC the Review
 * Queue's own delete uses.
 *
 * The board's rows are a read, and another session can move a page after
 * it. So Delete permanently names the status the row was read in, and the
 * server deletes only while the page is still archived, under that read's
 * ETag, and audits the delete itself; a page restored meanwhile answers 409,
 * and the row stays with the refusal shown. A restore here puts the page on
 * the live board above, so the page is asked to read that list again
 * (`onRestored`).
 */
import React, { useMemo, useState } from 'react';
import { Archive, ChevronDown, ChevronUp, Loader2, Search } from 'lucide-react';
import { Row, Rows } from '@/components/admin/shared/Rows';
import { Button } from '@/components/ui/button';
import DeletePieceModal from '@/components/admin/shared/piece-outputs/DeletePieceModal';
import RoleGate from '@/components/admin/RoleGate';
import EmptyState from '@/components/admin/shared/EmptyState';
import { postJSON } from '@/lib/api';
import { toDate } from '@/lib/dateUtils';
import { safeUrl } from '@/lib/safeUrl';
import { PROVIDER_OPTIONS as ADMIN_PROVIDER_OPTIONS } from '@/config/admin';
import { useContentTransitions } from '@/pages/admin/queue/useContentTransitions';
import {
  ARCHIVED_STATUS,
  filterAndSortArchivedItems,
  getProviderDisplay,
  getPublicUrl,
  getTypeLabel,
} from './editorItems';

// Every provider the site routes, from the registry (config/admin.js), so the
// filter cannot fall behind it again: VMware and Ansible were missing here.
// Matched by substring of the stored value, so the label's lower case works.
const PROVIDER_OPTIONS = ['All', ...ADMIN_PROVIDER_OPTIONS.map((option) => option.label)];

// Each sort, and what its two directions mean in words. The card's "Sorted
// by" line and the active sort button's name both say the direction, so they
// agree with the arrow: down for `desc`, up for `asc`. `start` is the
// direction a sort opens on when it is chosen: newest first for a date, A to
// Z for a name (Technology opened on Z to A before, #2064).
const SORT_OPTIONS = [
  {
    value: 'archivedAt',
    label: 'Archived date',
    desc: 'newest first',
    asc: 'oldest first',
    start: 'desc',
  },
  {
    value: 'publishedAt',
    label: 'Published date',
    desc: 'newest first',
    asc: 'oldest first',
    start: 'desc',
  },
  { value: 'provider', label: 'Technology', desc: 'Z to A', asc: 'A to Z', start: 'asc' },
];

/** "Archived Date, newest first": the sort and its direction, in words. */
const sortInWords = (field, dir) => {
  const option = SORT_OPTIONS.find((o) => o.value === field);
  return option ? `${option.label}, ${option[dir]}` : '';
};

// ── Archive board row ─────────────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/**
 * One archived page: its title, provider, type and dates, the public URL it
 * had, and the two ways out of the archive behind the publisher gate.
 */
function ArchiveRow({ item, busy, onRestore, onDelete }) {
  const publicUrl = getPublicUrl(item);
  const provider = getProviderDisplay(item);
  const archivedAt = toDate(item.archivedAt) || toDate(item.updatedAt);
  const publishedAt = toDate(item.blogPublishedAt);
  const title = item.Title || item.title || 'Untitled';
  const line = [
    provider === '—' ? '' : provider,
    getTypeLabel(item),
    publishedAt && `published ${DAY.format(publishedAt)}`,
    archivedAt && `archived ${DAY.format(archivedAt)}`,
  ].filter(Boolean);

  return (
    <Row
      data-testid="archive-row"
      title={title}
      actions={
        <>
          {publicUrl && (
            <Button asChild variant="outline" size="sm">
              <a
                href={safeUrl(publicUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${title} (opens in a new tab)`}
              >
                View
              </a>
            </Button>
          )}
          {/* Both ways out are a publisher's: Restore to live is the edge into
              published, Delete permanently the publisher RPC deleteContentItem.
              One gate, so the row reads the reason once (AP-F4). Below 1024px
              the gate may be narrower than its reason, so the reason wraps
              inside the row and does not push the Page sideways. */}
          <RoleGate
            minRole="publisher"
            reason="Restoring or deleting an archived page needs the publisher role."
            className="min-w-0 lg:shrink-0"
          >
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onRestore(item)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Restore to live
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={busy}
              onClick={() => onDelete(item)}
            >
              Delete permanently
            </Button>
          </RoleGate>
        </>
      }
    >
      {line.join(', ')}
    </Row>
  );
}

/** The chevron beside the active sort, pointing the way it sorts. */
function SortChevron({ active, dir }) {
  if (!active) return null;
  return dir === 'asc' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />;
}

/** Search, provider filter and the sort buttons above the rows. */
function ArchiveControls({
  search,
  onSearch,
  providerFilter,
  onProviderFilter,
  sortField,
  sortDir,
  onToggleSort,
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-56 flex-1 basis-64 md:max-w-sm">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-2"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search the archive"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search the archive"
          className="site-field pl-12"
        />
      </div>
      <select
        aria-label="Provider"
        className="site-field w-auto"
        value={providerFilter}
        onChange={(e) => onProviderFilter(e.target.value)}
      >
        {PROVIDER_OPTIONS.map((p) => (
          <option key={p} value={p}>
            {p === 'All' ? 'Every provider' : p}
          </option>
        ))}
      </select>
      <div role="group" aria-label="Sort by" className="flex flex-wrap gap-2">
        {SORT_OPTIONS.map((opt) => (
          <Button
            key={opt.value}
            type="button"
            size="sm"
            variant={sortField === opt.value ? 'secondary' : 'ghost'}
            onClick={() => onToggleSort(opt.value)}
            // The arrow is a picture only, so the active sort's name says
            // the direction too.
            aria-label={sortField === opt.value ? sortInWords(opt.value, sortDir) : undefined}
          >
            {opt.label}
            <SortChevron active={sortField === opt.value} dir={sortDir} />
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The rows, the spinner while they load, or the empty state. */
function ArchiveContent({ loading, items, filtered, busyId, onRestore, onDelete }) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        compact
        variant={filtered ? 'filtered' : 'empty'}
        title={filtered ? 'Nothing in the archive matches.' : 'The archive is empty.'}
        description="Archive a live article above, or on Live pages, and it comes here."
      />
    );
  }
  return (
    <Rows label="Archived pages">
      {items.map((item) => (
        <ArchiveRow
          key={item.id}
          item={item}
          busy={busyId === item.id}
          onRestore={onRestore}
          onDelete={onDelete}
        />
      ))}
    </Rows>
  );
}

/**
 * The Archive board (see the header): archived pages behind a disclosure, with
 * their own search, provider filter and sort, and Restore to live and Delete
 * permanently on each.
 */
export default function ArchiveBoard({ archivedList, loading, onRestored }) {
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveProviderFilter, setArchiveProviderFilter] = useState('All');
  const [archiveSortField, setArchiveSortField] = useState('archivedAt');
  const [archiveSortDir, setArchiveSortDir] = useState('desc');
  const [showArchive, setShowArchive] = useState(false);

  // Rows restored or deleted since the list was read leave without a refetch.
  const [goneIds, setGoneIds] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const transitions = useContentTransitions();
  const busyId =
    deletingId || Object.keys(transitions.loading).find((id) => transitions.loading[id]) || '';
  const actionError = deleteError || Object.values(transitions.errors).find(Boolean) || '';

  /**
   * Put an archived page back on the site; the row leaves the board, and the
   * page is asked to read its live list again.
   */
  const restore = async (item) => {
    const result = await transitions.transition(item, 'published', {
      markLive: true,
      reviewNotes: 'Restored to live from the Archive board',
      label: 'Restore',
    });
    if (!result) return;
    setGoneIds((prev) => ({ ...prev, [item.id]: true }));
    // Back on the site, so on the live board, which was read before this.
    onRestored?.(item);
  };

  /**
   * Delete the confirmed page for good, only while it is still archived
   * (expectedStatus), keeping the row and the server's sentence when it
   * refuses.
   */
  const deletePermanently = async () => {
    const item = deleteTarget;
    setDeleteTarget(null);
    if (!item) return;
    setDeleteError('');
    setDeletingId(item.id);
    try {
      // Only while it is still archived: the server refuses with 409 a page
      // another session restored (or moved) since this list was read.
      await postJSON('deleteContentItem', { contentId: item.id, expectedStatus: ARCHIVED_STATUS });
      setGoneIds((prev) => ({ ...prev, [item.id]: true }));
    } catch (err) {
      // A 409 is the server's own sentence: what changed, and that nothing
      // was deleted.
      setDeleteError(
        err?.status === 409 && err.message
          ? err.message
          : `Delete failed: ${err?.message || 'Unknown error'}`
      );
    } finally {
      setDeletingId('');
    }
  };

  const listed = useMemo(
    () => archivedList.filter((item) => !goneIds[item.id]),
    [archivedList, goneIds]
  );

  // Filtered + sorted archive items
  const filteredArchive = useMemo(() => {
    return filterAndSortArchivedItems(
      listed,
      archiveProviderFilter,
      archiveSearch,
      archiveSortField,
      archiveSortDir
    );
  }, [listed, archiveSearch, archiveProviderFilter, archiveSortField, archiveSortDir]);

  /** Sort by `field`: the same field again flips the direction, a new one starts on its own `start` (newest first for a date, A to Z for a name). */
  function toggleSort(field) {
    if (archiveSortField === field) {
      setArchiveSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setArchiveSortField(field);
      setArchiveSortDir(SORT_OPTIONS.find((o) => o.value === field)?.start || 'desc');
    }
  }

  const filtered = Boolean(archiveSearch) || archiveProviderFilter !== 'All';

  return (
    <section>
      <button
        type="button"
        className="flex items-center gap-2 w-full text-left"
        aria-expanded={showArchive}
        onClick={() => setShowArchive((v) => !v)}
      >
        <Archive className="h-5 w-5 text-muted-foreground" />
        <h2 className="type-section-title">Archive ({listed.length})</h2>
        {showArchive ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground ml-auto" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground ml-auto" />
        )}
      </button>

      {showArchive && (
        <div className="mt-6 space-y-6">
          <p className="m-0 max-w-prose text-ink-2">
            Pages you took off your site and kept. Restore to live puts one back as it was. Delete
            permanently removes it for good. Sorted by{' '}
            {sortInWords(archiveSortField, archiveSortDir)}.
          </p>
          <ArchiveControls
            search={archiveSearch}
            onSearch={setArchiveSearch}
            providerFilter={archiveProviderFilter}
            onProviderFilter={setArchiveProviderFilter}
            sortField={archiveSortField}
            sortDir={archiveSortDir}
            onToggleSort={toggleSort}
          />

          {actionError && (
            <p role="alert" className="text-sm text-destructive">
              {actionError}
            </p>
          )}

          <ArchiveContent
            loading={loading}
            items={filteredArchive}
            filtered={filtered}
            busyId={busyId}
            onRestore={restore}
            onDelete={setDeleteTarget}
          />
        </div>
      )}

      <DeletePieceModal
        contentId={deleteTarget?.id}
        open={Boolean(deleteTarget)}
        title="Delete this page permanently?"
        description="This removes the record and its live URL for good, and nothing brings it back. To put it back on the site instead, choose Restore to live."
        confirmLabel="Delete permanently"
        onConfirm={deletePermanently}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
