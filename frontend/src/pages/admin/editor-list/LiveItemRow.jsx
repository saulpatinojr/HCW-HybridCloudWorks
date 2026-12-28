/**
 * One row of the Editor list's live board: cover, title, what it is
 * and when it went live, with View, Edit, Unpublish and Archive. Its own module so the
 * page's truncation tests can stand a trivial element in for it (#1194): the
 * banner reads only how long each board came back, and five hundred full
 * rows in jsdom cost seconds a loaded machine does not have.
 */
import React, { useId } from 'react';
import MediaImage from '@/components/shared/MediaImage';
import { Link } from 'react-router';
import { Loader2, PenLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Row } from '@/components/admin/shared/Rows';
import RoleGate from '@/components/admin/RoleGate';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import { getResolvedCoverImageUrl } from '@/lib/blogUtils';
import { toDate } from '@/lib/dateUtils';
import { OFF_SITE_REASON, OFF_SITE_ROLE, UNPUBLISH_HINT } from '@/lib/offSiteWords';
import { safeUrl } from '@/lib/safeUrl';
import { contentStatusInfo } from '@/lib/status';
import { ARCHIVABLE_STATUSES } from '../livePages/useLivePageArchive';
import { getProviderDisplay, getPublicUrl, getTypeLabel } from './editorItems';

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
 * refuses both buttons from there for every role. Live pages disables its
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

const SINCE = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });

/** "Azure, Blog, live since October 1, 2026": what is known of the three. */
function whatAndSince(item) {
  const provider = getProviderDisplay(item);
  const liveAt = toDate(item.blogPublishedAt);
  return [
    provider === '—' ? '' : provider,
    getTypeLabel(item),
    liveAt && `live since ${SINCE.format(liveAt)}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * A live item, with its public link, Edit, and Unpublish and Archive, each of
 * which the page confirms first. Unpublish and Archive need the publisher
 * role; below it they are shown switched off with the reason under them.
 */
export default function LiveItemRow({ item, onArchive, onUnpublish, actionId }) {
  const coverUrl = getResolvedCoverImageUrl(item);
  const publicUrl = getPublicUrl(item);
  const title = item.Title || item.title || 'Untitled';
  const isActing = actionId === item.id;
  const blockedReason = offSiteBlockedReason(item);
  const raw = String(item.contentStatus || '');
  const unpublishBlocked = !UNPUBLISHABLE_STATUSES.includes(raw);
  const archiveBlocked = !ARCHIVABLE_STATUSES.includes(raw);
  const reasonId = useId();

  return (
    <Row
      picture={
        <MediaImage
          src={coverUrl}
          alt=""
          className="h-14 w-20 shrink-0 rounded-md object-cover"
          loading="lazy"
          fallback={
            <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-md bg-mid">
              <PenLine className="h-5 w-5 text-ink-2" aria-hidden="true" />
            </div>
          }
        />
      }
      title={title}
      facts={<StatusBadge content={item} />}
      actions={
        <>
          {publicUrl && (
            <Button asChild variant="outline" size="sm">
              <a
                href={safeUrl(publicUrl)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${title} on your site (opens in a new tab)`}
              >
                View
              </a>
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to={`/admin/editor/${item.id}`} aria-label={`Edit ${title}`}>
              Edit
            </Link>
          </Button>
          {/* Both buttons take a page off the site, which the server allows
              from the publisher role up: Unpublish is a publisher route, and
              Archive is refused below publisher for a page that is on the
              site. Below that role the row says so here, before the confirm
              step, with the same line Live pages uses (#2064). Below 1024px
              the reason may be wider than the buttons, so it wraps inside the
              row and does not push the Page sideways. */}
          <RoleGate
            minRole={OFF_SITE_ROLE}
            reason={OFF_SITE_REASON}
            className="min-w-0 lg:shrink-0"
          >
            <Button
              size="sm"
              variant="ghost"
              disabled={isActing || unpublishBlocked}
              aria-describedby={unpublishBlocked ? reasonId : undefined}
              onClick={() => onUnpublish(item)}
              title={unpublishBlocked ? blockedReason : UNPUBLISH_HINT}
            >
              {isActing && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Unpublish
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={isActing || archiveBlocked}
              aria-describedby={archiveBlocked ? reasonId : undefined}
              onClick={() => onArchive(item)}
              title={
                archiveBlocked
                  ? blockedReason
                  : 'Takes it off your site and keeps it in the archive'
              }
            >
              Archive
            </Button>
          </RoleGate>
          {/* A stage the server refuses both ways from, said once beside the
              buttons it switches off, as RoleGate says a missing role. */}
          {blockedReason && (
            <p id={reasonId} className="m-0 w-full text-sm text-ink-2 lg:max-w-xs">
              {blockedReason}
            </p>
          )}
        </>
      }
    >
      <p className="m-0">{whatAndSince(item)}</p>
      <TaxonomyChips item={item} className="max-w-full" />
    </Row>
  );
}
