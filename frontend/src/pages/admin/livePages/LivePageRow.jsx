/**
 * One row of Live pages: a live page's title, badges and URL, with Open
 * Editor, Archive and Open Live Page. A page whose record holds no web
 * address says so in place of the URL and has no Open Live Page (#1976).
 * Its own module so the page's truncation tests can stand a trivial element
 * in for it (#1194): the banner reads only how many records came back, and
 * five hundred full rows in jsdom cost seconds a loaded machine does not
 * have.
 */
import React from 'react';
import { Link } from 'react-router';
import { Archive, ExternalLink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import ArticleAudioButton from '@/components/admin/article-audio/ArticleAudioButton';
import RoleGate from '@/components/admin/RoleGate';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import { navItemById, satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { safeUrl } from '@/lib/safeUrl';
import { getLiveUrl } from '@/lib/livePages';
import { OFF_SITE_REASON, OFF_SITE_ROLE } from '@/lib/offSiteWords';
import { editorTargetId, getProvider, getTitle, getTypeLabel } from './liveItems';
import BrandChip from '@/components/admin/shared/BrandChip';

/** What a row says in place of its address when the record has no web address. */
const NO_WEB_ADDRESS = 'This record has no web address.';

/**
 * The Publish page's name, from the nav registry: a link for a role that may
 * open that page, plain words for one that may not.
 */
function PublishPageName({ page }) {
  const role = useAdminRole();
  if (!satisfiesRole(role, page.minRole)) return page.label;
  return (
    <Link to={page.to} className="text-foreground underline underline-offset-2">
      {page.label}
    </Link>
  );
}

/**
 * The one line a row shows in place of its address when the record holds no
 * web address (#1976). Such a page is still open to visitors, so it is
 * listed, but there is nothing here to link to.
 *
 * For a content record the line also says how to store an address: the Slug
 * control on that page's row of the Publish page writes the page's address
 * fields again (pages/admin/SetSlugPanel.jsx). A legacy blog has no row
 * there, so its line stops at the first sentence.
 */
function NoAddressNote({ item }) {
  const publish = item.__source === 'content' ? navItemById('publish') : null;
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      {NO_WEB_ADDRESS}
      {publish && (
        <>
          {' Use Slug on the '}
          <PublishPageName page={publish} />
          {' page to store one.'}
        </>
      )}
    </p>
  );
}

/** A row's address as a link, or the line that says the record has none. */
function LiveAddress({ item, liveUrl }) {
  if (!liveUrl) return <NoAddressNote item={item} />;
  return (
    <a
      href={safeUrl(liveUrl, '#')}
      target="_blank"
      rel="noreferrer"
      className="mt-2 block truncate text-sm text-foreground underline underline-offset-2"
    >
      {liveUrl}
    </a>
  );
}

/**
 * One live page: its title, badges and URL, with Open Editor, Archive and
 * Open Live Page. A page with no web address has no Open Live Page.
 */
export default function LivePageRow({ item, archiving, archiveBlockedReason, onArchive }) {
  const liveUrl = getLiveUrl(item);
  return (
    <div
      data-testid="live-page-row"
      className="flex flex-col gap-3 rounded-xl border p-4 md:p-6 lg:flex-row lg:items-center"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={getTitle(item)}>
          {getTitle(item)}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusBadge content={item} />
          <BrandChip name={getProvider(item)} />
          <Badge variant="secondary">{getTypeLabel(item)}</Badge>
          <TaxonomyChips item={item} className="max-w-full" />
          {item.listenAudio ? <Badge variant="outline">Has audio</Badge> : null}
        </div>
        <LiveAddress item={item} liveUrl={liveUrl} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" asChild>
          <Link to={`/admin/editor/${editorTargetId(item)}`}>Open Editor</Link>
        </Button>
        {item.__source === 'content' ? (
          <ArticleAudioButton item={item} title={getTitle(item)} />
        ) : null}
        {/* No confirm step: Archive is reversible from the toast it raises
            (AP-F13, #937). A row the API would refuse — a legacy blog with
            no content record behind it, or a live page in a status with no
            edge to archived — has the button disabled, and its title says
            why. Taking a page off the site is a publisher's edge
            (lib/cms/content-update.js), so below that role the gate says
            why first (AP-F4). The role and the line are shared with the
            Editor list's live rows (lib/offSiteWords.js). */}
        <RoleGate minRole={OFF_SITE_ROLE} reason={OFF_SITE_REASON}>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onArchive(item)}
            disabled={archiving || Boolean(archiveBlockedReason)}
            title={archiveBlockedReason || undefined}
          >
            <Archive className="mr-2 h-4 w-4" />
            {archiving ? 'Archiving…' : 'Archive'}
          </Button>
        </RoleGate>
        {liveUrl && (
          <Button size="sm" asChild>
            <a href={safeUrl(liveUrl)} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-2 h-4 w-4" />
              Open live page
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
