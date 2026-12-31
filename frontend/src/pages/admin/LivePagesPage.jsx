import React, { useMemo, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { Search } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import { usePublicData } from '@/hooks/usePublicData';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import CardHeading from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import PageHeader from '@/components/admin/shared/PageHeader';
import { fetchPublicPieces } from '@/lib/publicPieces';
import { selectLiveItems } from './livePages/liveItems';
import LegacyStatusCleanup from './livePages/LegacyStatusCleanup';
import LivePageRow from './livePages/LivePageRow';
import { useLivePageArchive } from './livePages/useLivePageArchive';

const LIVE_PAGES_HELP = [
  'What is here: every page a visitor can open on the site, with the URL the site serves it at.',
  'Nothing is drafted or approved here; this is the end of the pipeline. Open Editor to change a page, Open Live Page to see it as a visitor does.',
  'Archive takes the page off the site at once and lists it on the Editor page’s Archive board; the toast offers Undo for ten seconds. After that, Restore to live and Delete permanently are on the Archive board. Archive, Undo and Restore need the publisher role. Archive works on a published or rejected page; a live page in another status, such as Editing, is moved on from the Editor first.',
];

/**
 * The live pages: every page a visitor can open (#1992), read through
 * fetchPublicPieces (lib/publicPieces.js), which the Link hub shares. It asks
 * the server for the public site's own rule ordered by `_ts`, and against a
 * server from before #1992 falls back to the Live flag and the published
 * statuses together. The page orders the rows newest first itself
 * (getRecencyScore), and holds each to isLiveRecord again (selectLiveItems).
 */

/**
 * The Live pages page: every page the site serves, newest first, each with Open
 * Editor, Archive (a publisher's, with ten seconds of Undo) and Open Live Page.
 */
export default function LivePagesPage() {
  const { authReady } = useAuthReady();
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');

  const {
    data: contentItems,
    loading,
    error: contentError,
  } = usePublicData(() => fetchPublicPieces(), authReady ? `live-pages:content:${attempt}` : '');

  const { archivingId, archiveError, locallyArchivedKeys, archiveLivePage, archiveBlockedReason } =
    useLivePageArchive();

  const liveItems = useMemo(
    () =>
      selectLiveItems({
        contentItems,
        locallyDeletedKeys: locallyArchivedKeys,
        query,
      }),
    [contentItems, locallyArchivedKeys, query]
  );

  const renderStatusMessage = () => {
    if (loading) {
      return 'Loading live pages...';
    }

    const count = liveItems.length;
    return `${count} live ${count === 1 ? 'page' : 'pages'} found`;
  };

  const renderSearchCard = () => (
    <Card>
      <CardContent className="pt-6">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="live-pages-search" className="sr-only">
            Search live pages
          </label>
          <Input
            id="live-pages-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by title, provider, type, or live URL"
            className="pl-12"
          />
        </div>
        <LegacyStatusCleanup />
        <p className="mb-0 mt-3 text-sm text-muted-foreground">{renderStatusMessage()}</p>
        {archiveError && (
          <p role="alert" className={`mt-2 text-sm ${toneClasses('bad').text}`}>
            {archiveError}
          </p>
        )}
      </CardContent>
    </Card>
  );

  const renderLoadingCard = () => (
    <Card>
      <CardContent className="pt-6 text-sm text-muted-foreground">
        Loading live pages...
      </CardContent>
    </Card>
  );

  const renderContentErrorState = () => (
    <EmptyState
      variant="error"
      title="Live pages could not be loaded"
      description={contentError.message || 'The request failed.'}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );

  const renderLiveItemsCard = () => (
    <Card>
      {/* The sentence that said what the list holds was the grey line under
          the Page's title; it is behind this question mark now (#1951). */}
      <CardHeading title="Published URLs" className="pb-3" titleClassName="text-base">
        Public pages only. Draft, staged, or unpublished items do not appear here.
      </CardHeading>
      <CardContent className="space-y-2">
        {liveItems.map((item) => (
          <LivePageRow
            key={item.id}
            item={item}
            archiving={archivingId === item.id}
            archiveBlockedReason={archiveBlockedReason(item)}
            onArchive={archiveLivePage}
          />
        ))}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <PageHeader help={LIVE_PAGES_HELP} />

      {renderSearchCard()}

      {loading && renderLoadingCard()}
      {!loading && contentError && renderContentErrorState()}
      {!loading && !contentError && (contentItems ?? []).length >= 500 && (
        <p
          role="status"
          className={`mb-0 rounded-md border px-3 py-2 text-sm ${toneClasses('warn').box}`}
        >
          The first 500 items are shown. Anything older is not in this list or its search.
        </p>
      )}
      {!loading && !contentError && liveItems.length === 0 && (
        <EmptyState
          variant={query ? 'filtered' : 'empty'}
          title={query ? 'No live pages match the current filter.' : 'Nothing is live yet.'}
          description="Pages published from the Publish page appear here with their public URL."
        />
      )}
      {!loading && liveItems.length > 0 && renderLiveItemsCard()}
    </div>
  );
}
