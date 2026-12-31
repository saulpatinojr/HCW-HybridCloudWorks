/**
 * /admin/review-queue/:id — one item, on the board its type calls for (ADR 0033).
 *
 *   architecture  → ArchitectureReviewBoard
 *   framework     → FrameworkReviewBoard
 *   coder_corner  → the Coder Corner card with its approve / reject / restore
 *                   (it was shown on the Blog board, which knows nothing of
 *                   languages, difficulty or code previews)
 *   everything else → BlogReviewBoard
 *
 * Every save and publish here reports its outcome: a toast, an inline
 * message on the board, a real `saving` state on the buttons, and no
 * navigation after a save that did not land. Until 2026-10-03 the handlers
 * swallowed every error to console.error, passed `saving={false}` and
 * navigated regardless (ADR 0033 §1, bug 7). The writes are
 * review/useReviewActions; the page is one return over a view table.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { usePublicData } from '@/hooks/usePublicData';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import ArchitectureReviewBoard from '@/components/admin/ArchitectureReviewBoard';
import FrameworkReviewBoard from '@/components/admin/FrameworkReviewBoard';
import BlogReviewBoard from '@/components/admin/BlogReviewBoard';
import { CoderCornerReviewBoard } from '@/components/admin/CoderCornerReviewBoard';
import PipelineStepper from '@/components/admin/PipelineStepper';
import DeepReviewPanel from '@/components/admin/deep-review/DeepReviewPanel';
import EmptyState from '@/components/admin/shared/EmptyState';
import PageHeader from '@/components/admin/shared/PageHeader';
import DeletePieceModal from '@/components/admin/shared/piece-outputs/DeletePieceModal';
import PieceOutputsPanel from '@/components/admin/shared/piece-outputs/PieceOutputsPanel';
import RelationsEditor from '@/components/admin/shared/RelationsEditor';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import CutBadge from '@/components/admin/shared/CutBadge';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import TaxonomyPicker from '@/components/admin/shared/TaxonomyPicker';
import { postJSON, getJSON } from '@/lib/api';
import { contentStatusInfo } from '@/lib/status';
import { resolveIdeaOrigin, resolveKind } from '@/lib/taxonomy';
import { useContentTransitions } from './queue/useContentTransitions';
import { useReviewActions } from './review/useReviewActions';

const REVIEW_HELP = [
  'What arrives here: one item from the Review queue, on the board its type calls for (blog, framework, architecture blueprint or Coder Corner).',
  'Read it, correct its details, then press Save, Approve or Reject. A framework or blueprint is saved from its own board.',
  'Say what the item becomes and how it started before you approve it. That decides which tools you can use next.',
  'Where it goes next: an approved item appears in the Editor for polishing and then on the Publish page; a rejected one decays unless restored from the queue.',
];

const BOARD_LABEL = {
  architecture: 'Architecture Studio',
  framework: 'Framework Studio',
  coder_corner: 'Coder Corner',
};

/** The Coder Corner card's `statusFilter`, from the item's own status. */
function coderCornerFilterFor(blog) {
  const info = contentStatusInfo(blog);
  if (info.id === 'live') return 'approved,forge_ready,published';
  if (['draft', 'ingested', 'inspected'].includes(info.id)) return 'needs_review';
  return info.id;
}

/** Kind and idea origin, editable in the header and saved through updateContentItem. */
function TaxonomyEditor({ blog, blogId, onSaved }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => ({
    kind: resolveKind(blog),
    ideaOrigin: resolveIdeaOrigin(blog),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await postJSON('updateContentItem', { contentId: blogId, updates: draft });
      toast({ title: 'Classification saved', description: 'Kind and idea origin updated.' });
      setOpen(false);
      onSaved?.(draft);
    } catch (err) {
      setError(err?.message || 'The classification could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <TaxonomyChips item={{ ...blog, ...draft }} className="min-w-0 max-w-full" />
        <Button
          variant="ghost"
          size="sm"

          onClick={() => setOpen(true)}
        >
          Change
        </Button>
      </span>
    );
  }

  return (
    <Card className="w-full">
      <CardContent className="space-y-3 pt-6">
        <TaxonomyPicker
          kind={draft.kind}
          ideaOrigin={draft.ideaOrigin}
          onChange={setDraft}
          disabled={saving}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
            Save classification
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** The Coder Corner board on the review page: the card, with the shared transitions. */
function CoderCornerReviewPanel({ blog, blogId, onTransitioned }) {
  const [confirmTarget, setConfirmTarget] = useState(null);
  const transitions = useContentTransitions({ onTransitioned });
  const statusFilter = coderCornerFilterFor(blog);

  const handleConfirm = async () => {
    const target = confirmTarget;
    setConfirmTarget(null);
    if (!target) return;
    if (target.type === 'reject') {
      await transitions.reject(blogId, { reviewNotes: 'Rejected from the review page' });
    } else if (target.type === 'restore') {
      await transitions.restore(blogId, { reviewNotes: 'Restored from rejected' });
    }
  };

  return (
    <>
      <CoderCornerReviewBoard
        item={blog}
        statusFilter={statusFilter}
        isLoading={transitions.loading[blogId]}
        itemError={transitions.errors[blogId]}
        handleApprove={() =>
          transitions.approve(blog, { reviewNotes: 'Approved from the review page' })
        }
        handleReject={() => setConfirmTarget({ type: 'reject' })}
        handleRestore={() => setConfirmTarget({ type: 'restore' })}
      />
      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.type === 'reject' ? 'Reject this coder corner item?' : 'Restore this item?'
        }
        description={
          confirmTarget?.type === 'reject'
            ? 'Rejected items stay recoverable for about eight days before they are removed.'
            : 'This returns it to the review queue as Inspected.'
        }
        confirmLabel={confirmTarget?.type === 'reject' ? 'Reject' : 'Restore'}
        destructive={confirmTarget?.type === 'reject'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  );
}

/** The board the item's type calls for, wired to the page's writes. */
function ReviewBoard({ blog, blogId, refresh, boardError, actions }) {
  if (blog.type === 'architecture') {
    return (
      <ArchitectureReviewBoard
        blog={blog}
        saving={actions.saving}
        error={boardError}
        onSave={(formData) => actions.saveFields(formData, 'Blueprint')}
        onPublish={(formData) => actions.publishFields(formData, 'architecture', 'Blueprint')}
      />
    );
  }
  if (blog.type === 'framework') {
    return (
      <>
        <FrameworkReviewBoard
          blog={blog}
          saving={actions.saving}
          error={boardError}
          onSave={(formData) => actions.saveFields(formData, 'Framework')}
          onPublish={(formData) => actions.publishFields(formData, 'framework', 'Framework')}
          onDelete={() => actions.setFrameworkDeleteOpen(true)}
        />
        <DeletePieceModal
          contentId={blogId}
          open={actions.frameworkDeleteOpen}
          title="Delete this framework?"
          description="This content item will be permanently deleted. This cannot be undone."
          confirmLabel="Delete"
          onConfirm={actions.doFrameworkDelete}
          onCancel={() => actions.setFrameworkDeleteOpen(false)}
        />
      </>
    );
  }
  if (blog.type === 'coder_corner') {
    return <CoderCornerReviewPanel blog={blog} blogId={blogId} onTransitioned={refresh} />;
  }
  return <BlogReviewBoard blog={blog} blogId={blogId} onChanged={refresh} />;
}

/** The board types the Deep review reads (ADR 0051): the blog board's items. */
const NOT_REVIEWED_TYPES = new Set(['architecture', 'framework', 'coder_corner']);

/** The text the server's review reads, in its order (content-quality.js, the blog contract's body fields). */
const firstField = (blog, fields) => fields.map((field) => blog[field]).find(Boolean) || '';
const reviewedTextOf = (blog) => ({
  title: firstField(blog, ['Title', 'title']),
  subtitle: firstField(blog, ['Summary', 'summary', 'subtitle', 'Subtitle']),
  body: firstField(blog, ['postContent', 'blogDraft', 'content', 'Content']),
});

function ReviewLoading() {
  return (
    <div className="flex items-center justify-center py-12 text-muted-foreground" role="status">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> Loading content…
    </div>
  );
}

/** The review page when its item cannot be read: the reason, Try again, and a way back. */
function ReviewUnavailable({ error, refresh, navigate }) {
  return (
    <EmptyState
      variant="error"
      title="This item could not be loaded"
      description={error?.message || 'It may have been deleted, or the request failed.'}
      onRetry={refresh}
      action={
        <Button variant="outline" size="sm" onClick={() => navigate('/admin/review-queue')}>
          Back to Queue
        </Button>
      }
    />
  );
}

/**
 * The review page for a loaded item: its header, the board for its type and the
 * sidebar of workflow actions, with the board's last refusal shown.
 */
function ReviewContent({ blog, blogId, refresh, navigate, transitions, actions }) {
  const boardLabel = BOARD_LABEL[blog.type] || 'Blog review';
  const boardError = actions.boardError || transitions.errors[blogId] || null;
  return (
    <div className="space-y-6">
      <PageHeader
        title={blog.Title || blog.title || 'Untitled'}
        description={`Reviewing on the ${boardLabel} board.`}
        help={REVIEW_HELP}
        status={
          <>
            <StatusBadge content={blog} />
            <CutBadge variant="outline" text={boardLabel} />
            <TaxonomyEditor blog={blog} blogId={blogId} onSaved={refresh} />
          </>
        }
        actions={
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/review-queue')}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Back to Queue
          </Button>
        }
      >
        <PipelineStepper item={blog} />
      </PageHeader>

      <ReviewBoard
        blog={blog}
        blogId={blogId}
        refresh={refresh}
        boardError={boardError}
        actions={actions}
      />
      {/* What the piece covers, for every board: saved on its own, like the
          classification in the header. */}
      <RelationsEditor
        contentId={blogId}
        relations={blog.relations}
        onSaved={refresh}
        preferredTechnology={blog.cloudProvider || blog['Cloud Provider'] || undefined}
      />
      <PieceOutputsPanel contentId={blogId} revision={blog.updatedAt} />
      {!NOT_REVIEWED_TYPES.has(blog.type) && (
        // Reads the stored article, so Save on the board first; the board's
        // own unsaved edits are not visible here.
        <DeepReviewPanel
          contentId={blogId}
          review={blog.deepReview || null}
          text={reviewedTextOf(blog)}
          onReviewed={refresh}
        />
      )}
    </div>
  );
}

/** Loading, unavailable, or the item on its board — first match wins. */
const REVIEW_VIEWS = [
  [(p) => p.loading && !p.blog, ReviewLoading],
  [(p) => Boolean(p.error) || !p.blog, ReviewUnavailable],
  [() => true, ReviewContent],
];

export default function ReviewPage() {
  const { blogId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const {
    data: blog,
    error,
    loading,
  } = usePublicData(
    () =>
      getJSON(`cms/content/item?contentId=${encodeURIComponent(blogId)}`).then((res) => res.item),
    blogId ? `review:${blogId}:${version}` : ''
  );

  const transitions = useContentTransitions({
    onTransitioned: (_id, result) => {
      toast({
        title: result?.to ? `Moved to ${contentStatusInfo(result.to).label}` : 'Status updated',
      });
      refresh();
    },
  });
  const actions = useReviewActions({ blogId, transitions, navigate, toast });

  const view = useMemo(() => ({ blog, error, loading }), [blog, error, loading]);
  const [, View] = REVIEW_VIEWS.find(([when]) => when(view));
  return (
    <View
      blog={blog}
      blogId={blogId}
      error={error}
      loading={loading}
      refresh={refresh}
      navigate={navigate}
      transitions={transitions}
      actions={actions}
    />
  );
}
