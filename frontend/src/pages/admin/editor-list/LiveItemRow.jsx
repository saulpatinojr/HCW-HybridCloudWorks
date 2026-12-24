/**
 * One row of the Editor list's live board: cover, title, badges and date,
 * with View live page, Edit, Unpublish and Archive. Its own module so the
 * page's truncation tests can stand a trivial element in for it (#1194): the
 * banner reads only how long each board came back, and five hundred full
 * rows in jsdom cost seconds a loaded machine does not have.
 */
import React, { useId } from 'react';
import MediaImage from '@/components/shared/MediaImage';
import { Link } from 'react-router';
import { Archive, ExternalLink, EyeOff, Loader2, PenLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import RoleGate from '@/components/admin/RoleGate';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import { getResolvedCoverImageUrl, formatPostDate } from '@/lib/blogUtils';
import { OFF_SITE_REASON, OFF_SITE_ROLE, UNPUBLISH_HINT } from '@/lib/offSiteWords';
import { safeUrl } from '@/lib/safeUrl';
import { contentStatusInfo } from '@/lib/status';
import { ARCHIVABLE_STATUSES } from '../livePages/useLivePageArchive';
import {
  TYPE_BADGE,
  getContentType,
  getProviderDisplay,
  getPublicUrl,
  getTypeLabel,
} from './editorItems';

/**
 * The statuses the server unpublishes from: published and approved, under
 * each spelling it reads as one of them (UNPUBLISHABLE_STATUSES and
 * STATUS_ALIASES in functions/src/lib). Any other status is refused with
 * "Cannot unpublish content from status …", for every role.
 */
export const UNPUBLISHABLE_STATUSES = Object.freeze([
  'published',
  'published_blog',
  'published_news',
  'published_both',
  'approved',
  'approved_blog',
  'approved_news',
]);

/**
 * Why Unpublish and Archive cannot be used on this live row, as one
 * sentence, or '' when both can. A row can be live while its stage is
 * Editing (sent back to the editor while it stays up), and the server
 * refuses both buttons from there for every role. Live Pages disables its
 * Archive the same way (archiveBlockedReason, #2064). The status is read on
 * its own, not as "Live", which is what the row's badge shows.
 */
export function offSiteBlockedReason(item) {
  const raw = String(item?.contentStatus || '');
  const canUnpublish = UNPUBLISHABLE_STATUSES.includes(raw);
  const canArchive = ARCHIVABLE_STATUSES.includes(raw);
  if (canUnpublish && canArchive) return '';
  const { id, label } = contentStatusInfo(raw);
  // A spelling the badge reads as an accepted stage and the server does not
  // ("Published"): "this one is Published" would contradict itself.
  const status = (acceptedIds) =>
    acceptedIds.includes(id) ? `its status is written “${raw}”` : `this one is ${label}`;
  if (!canUnpublish && !canArchive) {
    return `Unpublish needs a published or approved page, and Archive a published or rejected one; ${status(['published', 'approved', 'rejected'])}. Press Edit to move it on first.`;
  }
  if (!canUnpublish) {
    return `Unpublish needs a published or approved page; ${status(['published', 'approved'])}.`;
  }
  return `Archive needs a published or rejected page; ${status(['published', 'rejected'])}.`;
}

/**
 * A live item, with its public link, Edit, and Unpublish and Archive, each of
 * which the page confirms first. Unpublish and Archive need the publisher
 * role; below it they are shown switched off with the reason under them.
 */
export default function LiveItemRow({ item, onArchive, onUnpublish, actionId }) {
  const coverUrl = getResolvedCoverImageUrl(item);
  const type = getContentType(item);
  const publicUrl = getPublicUrl(item);
  const provider = getProviderDisplay(item);
  const title = item.Title || item.title || 'Untitled';
  const isActing = actionId === item.id;
  const blockedReason = offSiteBlockedReason(item);
  const raw = String(item.contentStatus || '');
  const unpublishBlocked = !UNPUBLISHABLE_STATUSES.includes(raw);
  const archiveBlocked = !ARCHIVABLE_STATUSES.includes(raw);
  const reasonId = useId();

  return (
    // On a narrow screen the buttons go on a line of their own under the
    // title. In one row they took the whole width, so the title was squeezed
    // to nothing and the row ran off the side of a phone (#2054).
    <div className="flex flex-col gap-3 px-4 py-3 rounded-xl border bg-card hover:bg-muted/40 transition-colors lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <MediaImage
          src={coverUrl}
          alt=""
          className="h-12 w-16 object-cover rounded shrink-0"
          loading="lazy"
          fallback={
            <div className="h-12 w-16 rounded bg-muted shrink-0 flex items-center justify-center">
              <PenLine className="h-4 w-4 text-muted-foreground" />
            </div>
          }
        />

        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate" title={title}>
            {title}
          </p>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <StatusBadge content={item} size="xs" />
            <Badge variant="outline" className="text-xs">
              {provider}
            </Badge>
            <span
              className={`inline-flex px-1.5 py-0.5 rounded text-xs font-medium ${TYPE_BADGE[type] || TYPE_BADGE.blog}`}
            >
              {getTypeLabel(item)}
            </span>
            <TaxonomyChips item={item} className="max-w-full" />
            <span className="text-xs text-muted-foreground">
              {formatPostDate(item.blogPublishedAt)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0 lg:flex-nowrap">
        {publicUrl && (
          <a
            href={safeUrl(publicUrl)}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            title="View live page"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
        <Link
          to={`/admin/editor/${item.id}`}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 text-xs font-medium transition-colors"
        >
          <PenLine className="h-3.5 w-3.5" />
          Edit
        </Link>
        {/* Both buttons take a page off the site, which the server allows
            from the publisher role up: Unpublish is a publisher route, and
            Archive is refused below publisher for a page that is on the
            site. Below that role the row says so here, before the confirm
            step, with the same line Live Pages uses (#2064). Below 1024px
            the reason may be wider than the buttons, so it wraps inside the
            row and does not push the Page sideways. */}
        <RoleGate minRole={OFF_SITE_ROLE} reason={OFF_SITE_REASON} className="min-w-0 lg:shrink-0">
          <Button
            size="sm"
            variant="outline"
            className="gap-1 text-xs"
            disabled={isActing || unpublishBlocked}
            aria-describedby={unpublishBlocked ? reasonId : undefined}
            onClick={() => onUnpublish(item)}
            title={unpublishBlocked ? blockedReason : UNPUBLISH_HINT}
          >
            {isActing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            Unpublish
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="gap-1 text-xs text-muted-foreground hover:text-foreground"
            disabled={isActing || archiveBlocked}
            aria-describedby={archiveBlocked ? reasonId : undefined}
            onClick={() => onArchive(item)}
            title={archiveBlocked ? blockedReason : 'Archive — move to archive board'}
          >
            {isActing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            Archive
          </Button>
        </RoleGate>
        {/* A stage the server refuses both ways from, said once beside the
            buttons it switches off, as RoleGate says a missing role. */}
        {blockedReason && (
          <p id={reasonId} className="mb-0 w-full text-xs text-muted-foreground lg:max-w-xs">
            {blockedReason}
          </p>
        )}
      </div>
    </div>
  );
}
