/**
 * /admin/frameworks — framework content (matrices, pillars, structured
 * guides), listed by status with approve / reject / restore. The list, the
 * filters and the transitions are TypedReviewList (ADR 0033 §2); this file
 * is the framework card and the page's words.
 */
import React from 'react';
import MediaImage from '@/components/shared/MediaImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import TypedReviewList, { canApproveIn, canRejectIn } from '@/components/admin/TypedReviewList';
import { getResolvedCoverImageUrl } from '@/lib/blogUtils';
import { ADMIN_ROUTES } from '@/config/admin';
import { CheckCircle, XCircle, Eye, Edit3, Loader2, Undo2 } from 'lucide-react';
import BrandChip from '@/components/admin/shared/BrandChip';
import NewFrameworkButton from '@/components/admin/framework-board/NewFrameworkButton';
import { frameworkBoardPath } from '@/components/admin/framework-board/newFramework';

const FRAMEWORKS_HELP = [
  'What arrives here: a framework started with New framework on this page, content created with the Framework type on Submit URLs, or a piece classified as a framework on the review page.',
  'A framework is a structured guide: its pillars or concepts with a summary for each, patterns, an IaC example and official sources. Its board on the review page has a tab for each. Scores are optional and show on the site only with a source link and the date it was checked.',
  'What to do: View opens the review board; Approve sends it to the Editor and Publish stages; Reject removes it (recoverable for about eight days).',
  'Where it goes next: approved frameworks are polished in the Editor and go live from the Publish page under /<provider>/frameworks.',
];

function getEditorPath(id) {
  return ADMIN_ROUTES.EDITOR.replace(':id', id);
}

function FrameworkActions({
  item,
  statusFilter,
  isLoading,
  handleApprove,
  handleReject,
  handleRestore,
  navigate,
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => navigate(frameworkBoardPath(item.id))}
        className="gap-1"
      >
        <Eye className="h-4 w-4" /> View
      </Button>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigate(getEditorPath(item.id))}
        className="gap-1"
      >
        <Edit3 className="h-4 w-4" /> Edit
      </Button>

      {canApproveIn(statusFilter) && !item.Live && (
        <Button
          variant="default"
          size="sm"
          onClick={() => handleApprove(item.id)}
          disabled={Boolean(isLoading)}
          className="gap-1"
        >
          {isLoading === 'approving' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle className="h-4 w-4" />
          )}
          Approve
        </Button>
      )}
      {canRejectIn(statusFilter, item) && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => handleReject(item.id)}
          disabled={Boolean(isLoading)}
          className="gap-1 text-destructive hover:text-destructive"
        >
          {isLoading === 'rejecting' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <XCircle className="h-4 w-4" />
          )}
          Reject
        </Button>
      )}

      {statusFilter === 'rejected' && (
        <Button
          variant="default"
          size="sm"
          onClick={() => handleRestore(item.id)}
          disabled={Boolean(isLoading)}
          className="gap-1"
        >
          {isLoading === 'restoring' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Undo2 className="h-4 w-4" />
          )}
          Restore
        </Button>
      )}
    </div>
  );
}

export function FrameworkCard({ item, itemError, ...actions }) {
  const coverUrl = getResolvedCoverImageUrl(item);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col sm:flex-row gap-4 p-4">
        <MediaImage
          src={coverUrl}
          alt=""
          className="w-full sm:w-32 h-24 object-cover rounded-md shrink-0"
          loading="lazy"
          fallback={false}
        />
        {/* `min-w-0` lets the text column be narrower than a long word or a
            long chip, so both are cut inside the card and not by its edge. */}
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h3
              className="type-card-title line-clamp-2 break-words"
              title={item.Title || item.title || undefined}
            >
              {item.Title || item.title || 'Untitled framework'}
            </h3>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <StatusBadge content={item} />
              <BrandChip name={item['Cloud Provider'] || item.cloudProvider || 'Unknown'} />
              {item.category && <Badge variant="secondary">{item.category}</Badge>}
              <TaxonomyChips item={item} className="max-w-full" />
            </div>
          </div>

          <p className="text-sm text-muted-foreground line-clamp-2">
            {item.Summary || item.summary || 'No summary available'}
          </p>

          {item.sourceUrl && (
            <a
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-foreground underline underline-offset-2"
            >
              View source
            </a>
          )}

          <FrameworkActions item={item} {...actions} />
          {itemError && <p className="last:mb-0 mt-1 text-sm text-destructive">{itemError}</p>}
        </div>
      </div>
    </Card>
  );
}

export default function FrameworksPage() {
  return (
    <TypedReviewList
      type="framework"
      help={FRAMEWORKS_HELP}
      nouns={{ singular: 'framework', plural: 'frameworks' }}
      headerActions={<NewFrameworkButton />}
      renderCard={(props) => <FrameworkCard key={props.item.id} {...props} />}
    />
  );
}
