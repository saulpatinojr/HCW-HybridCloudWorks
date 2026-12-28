import React, { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { usePublicData } from '@/hooks/usePublicData';
import { useAuthReady } from '@/hooks/useAuthReady';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import PageHeader from '@/components/admin/shared/PageHeader';
import { getJSON } from '@/lib/api';
import { UNPUBLISH_FROM_EDITOR } from '@/lib/offSiteWords';
import ArchiveBoard from './editor-list/ArchiveBoard';
import ArticleList from './editor-list/ArticleList';
import { useLiveRowActions } from './editor-list/useLiveRowActions';
import {
  ARCHIVED_STATUS,
  filterAndSortDraftItems,
  filterAndSortLiveItems,
} from './editor-list/editorItems';

/**
 * The server's list ceiling (functions/src/lib/cms-content.js LIST_MAX_LIMIT).
 * A board that comes back exactly this long was cut, and says so (AP-F6,
 * #930); before that the cut was silent and the search ran over the part
 * that arrived.
 */
export const LIST_PAGE = 500;

const EDITOR_HELP = [
  'What you approve on the Review queue comes here, and so does what Forge Studio finished or the check sent back.',
  'Edit opens an article: its text, details, pictures and the day it goes live.',
  'When it is ready, send it to Publish from there.',
  'Unpublish takes an article off your site and brings it back here. Archive puts it away, in the archive below.',
];

// ── Main page ─────────────────────────────────────────────────────────────────

/**
 * The Editor: every article, before and after it goes live, in one list, the
 * ones still being worked first; under it, the archive.
 */
export default function EditorListPage() {
  const { authReady } = useAuthReady();

  const listContent = (qs) => getJSON(`cms/content?${qs}`).then((res) => res.items || []);
  // Retry re-keys the three reads; usePublicData fetches again on a new key.
  const [attempt, setAttempt] = useState(0);
  // A restore on the Archive board puts a page back on the site: the live
  // read alone is re-keyed, so the page shows on the live board without a
  // reload (the archive board drops its own row).
  const [liveRead, setLiveRead] = useState(0);
  // An archive on a live row moves the page from the live board to the
  // Archive board: both reads are re-keyed after it succeeds, so the row
  // leaves at once. It stayed until a reload, and a second press then got
  // the server's "Invalid transition" (#2064).
  const [archivedRead, setArchivedRead] = useState(0);
  const {
    data: liveItems,
    loading: liveLoading,
    error: liveError,
  } = usePublicData(
    () => listContent(`live=true&limit=${LIST_PAGE}`),
    authReady ? `editor:live:${attempt}:${liveRead}` : ''
  );
  const {
    data: archivedItems,
    loading: archiveLoading,
    error: archiveError,
  } = usePublicData(
    () => listContent(`status=${ARCHIVED_STATUS}&limit=${LIST_PAGE}`),
    authReady ? `editor:archived:${attempt}:${archivedRead}` : ''
  );
  const {
    data: draftItems,
    loading: draftLoading,
    error: draftError,
  } = usePublicData(
    () => listContent(`status=editing,approved,forge_ready,needs_rework&limit=${LIST_PAGE}`),
    authReady ? `editor:drafts:${attempt}` : ''
  );

  const loading = liveLoading || archiveLoading || draftLoading;
  // The hooks' errors were read by nobody: a 401 or a 5xx rendered as "No
  // items match your filters" (AP-F6, #930).
  const loadError = liveError || draftError || archiveError;
  const liveList = useMemo(() => liveItems ?? [], [liveItems]);
  const draftList = useMemo(() => draftItems ?? [], [draftItems]);
  const archivedList = useMemo(() => archivedItems ?? [], [archivedItems]);
  const truncated = [liveList, draftList, archivedList].some((list) => list.length >= LIST_PAGE);

  // Live board state
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  // Which half of the list shows: all, what is not live yet, or what is live.
  const [place, setPlace] = useState('all');

  // Action state
  const [unpublishTarget, setUnpublishTarget] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const { actionId, actionError, doUnpublish, doArchive } = useLiveRowActions({
    onArchived: () => {
      setLiveRead((n) => n + 1);
      setArchivedRead((n) => n + 1);
    },
  });

  // Filtered live items
  const filteredLive = useMemo(() => {
    return filterAndSortLiveItems(liveList, typeFilter, search);
  }, [liveList, search, typeFilter]);

  const filteredDrafts = useMemo(() => {
    return filterAndSortDraftItems(draftList, typeFilter, search);
  }, [draftList, search, typeFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        help={EDITOR_HELP}
        actions={
          <Button asChild>
            <Link to="/admin/new-content">Start an article</Link>
          </Button>
        }
      >
        {actionError && (
          <p role="alert" className="m-0 text-destructive">
            {actionError}
          </p>
        )}
      </PageHeader>

      <ArticleList
        drafts={filteredDrafts}
        live={filteredLive}
        filter={{ search, setSearch, typeFilter, setTypeFilter, place, setPlace }}
        loading={loading}
        error={loadError}
        truncatedAt={truncated ? LIST_PAGE : 0}
        onRetry={() => setAttempt((n) => n + 1)}
        rowActions={{ actionId, onUnpublish: setUnpublishTarget, onArchive: setArchiveTarget }}
      />
      <ArchiveBoard
        archivedList={archivedList}
        loading={archiveLoading}
        onRestored={() => setLiveRead((n) => n + 1)}
      />

      {/* ── Confirm modals ── */}
      <ConfirmModal
        open={Boolean(unpublishTarget)}
        title="Unpublish this article?"
        description={UNPUBLISH_FROM_EDITOR}
        confirmLabel="Unpublish"
        onConfirm={() => {
          const item = unpublishTarget;
          setUnpublishTarget(null);
          doUnpublish(item);
        }}
        onCancel={() => setUnpublishTarget(null)}
      />
      <ConfirmModal
        open={Boolean(archiveTarget)}
        title="Archive this article?"
        description="It comes off your site and moves to the archive below. You can restore it from there."
        confirmLabel="Archive"
        onConfirm={() => {
          const item = archiveTarget;
          setArchiveTarget(null);
          doArchive(item);
        }}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
