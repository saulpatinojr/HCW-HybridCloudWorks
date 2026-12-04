import React, { useMemo, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { Globe, Search } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList } from '@/lib/publicApi';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import CardHeading from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import InfoCard from '@/components/admin/shared/InfoCard';
import PageHeader from '@/components/admin/shared/PageHeader';
import { getJSON } from '@/lib/api';
import { liveRecordKey, selectLiveItems } from './livePages/liveItems';
import LivePageRow from './livePages/LivePageRow';
import { useLivePageArchive } from './livePages/useLivePageArchive';

const LIVE_PAGES_HELP = [
  'What is here: every page a visitor can open on the site, with the URL the site serves it at.',
  'Nothing is drafted or approved here; this is the end of the pipeline. Open Editor to change a page, Open Live Page to see it as a visitor does.',
  'Archive takes the page off the site at once and lists it on the Editor page’s Archive board; the toast offers Undo for ten seconds. After that, Restore to live and Delete permanently are on the Archive board. Archive, Undo and Restore need the publisher role. Archive works on a published or rejected page; a live page in another status, such as Editing, is moved on from the Editor first.',
  'Older, read-only legacy pages can be added with the checkbox.',
];

/**
 * The live pages: every page a visitor can open (#1992). `public=true` is the
 * public site's own rule on the server, and the page holds each row to the
 * same rule again (isLiveRecord). `live=true` is sent beside it for a server
 * from before #1992, which ignores `public` and answers the Live flag as it
 * always did, so the page works against either server.
 *
 * No `sort`. It used to ask for `sort=publishedAt`, and Cosmos leaves a
 * document without that field out of an ORDER BY, so a live page with no
 * publish date (an older one) was never listed. The 500 the filter admits
 * come back in no promised order, and the page orders them newest first
 * itself (getRecencyScore). The site has far fewer live pages than 500.
 */
export const LIVE_PAGES_QUERY = 'cms/content?live=true&public=true&limit=500';

/**
 * The Live Pages page: every page the site serves, newest first, each with Open
 * Editor, Archive (a publisher's, with ten seconds of Undo) and Open Live Page.
 */
export default function LivePagesPage() {
  const { authReady } = useAuthReady();
  const [includeLegacyPages, setIncludeLegacyPages] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');

  const {
    data: contentItems,
    loading: contentLoading,
    error: contentError,
  } = usePublicData(
    () => getJSON(LIVE_PAGES_QUERY).then((res) => res.items || []),
    authReady ? `live-pages:content:${attempt}` : ''
  );

  // Legacy blogs via the public list — this page only renders live records,
  // which is exactly the server-side public filter.
  const { data: blogItems, loading: blogsLoading } = usePublicData(
    () => fetchPublicContentList({ limit: 250, source: 'blogs' }),
    authReady && includeLegacyPages ? 'live-pages:legacy' : ''
  );

  const { archivingId, archiveError, locallyArchivedKeys, archiveLivePage, archiveBlockedReason } =
    useLivePageArchive();

  const loading = contentLoading || (includeLegacyPages && blogsLoading);

  const liveItems = useMemo(
    () =>
      selectLiveItems({
        contentItems,
        blogItems,
        includeLegacyPages,
        locallyDeletedKeys: locallyArchivedKeys,
        query,
      }),
    [blogItems, contentItems, includeLegacyPages, locallyArchivedKeys, query]
  );

  const renderStatusMessage = () => {
    if (loading) {
      return 'Loading live pages...';
    }

    return `${liveItems.length} live pages found`;
  };

  const renderSearchCard = () => (
    <Card>
      <CardContent className="pt-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="live-pages-search" className="sr-only">
            Search live pages
          </label>
          <Input
            id="live-pages-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by title, provider, type, or live URL"
            className="pl-9"
          />
        </div>
        {/* What the box does is behind the question mark beside it (#1951).
            The question mark is outside the label: inside it, a screen
            reader would read the button's name as part of the box's name. */}
        <div className="mt-3 flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={includeLegacyPages}
              onChange={(event) => setIncludeLegacyPages(event.target.checked)}
              className="h-4 w-4 rounded border-border"
            />
            Include legacy `blogs` pages
          </label>
          <InfoCard label="About legacy pages">
            Legacy pages are older records from the retired blogs collection. They are left out
            unless this box is ticked, and they are read-only here.
          </InfoCard>
        </div>
        <p className="mb-0 mt-3 text-xs text-muted-foreground">{renderStatusMessage()}</p>
        {archiveError && (
          <p role="alert" className={`mt-2 text-xs ${toneClasses('bad').text}`}>
            {archiveError}
          </p>
        )}
      </CardContent>
    </Card>
  );

  const renderLoadingCard = () => (
    <Card>
      <CardContent className="pt-4 text-sm text-muted-foreground">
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
            key={liveRecordKey(item)}
            item={item}
            archiving={archivingId === liveRecordKey(item)}
            archiveBlockedReason={archiveBlockedReason(item)}
            onArchive={archiveLivePage}
          />
        ))}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <PageHeader icon={Globe} help={LIVE_PAGES_HELP} />

      {renderSearchCard()}

      {loading && renderLoadingCard()}
      {!loading && contentError && renderContentErrorState()}
      {!loading && !contentError && (contentItems ?? []).length >= 500 && (
        <p
          role="status"
          className={`mb-0 rounded-md border px-3 py-2 text-xs ${toneClasses('warn').box}`}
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
