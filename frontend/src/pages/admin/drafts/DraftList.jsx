/**
 * The left column of /admin/drafts: every draft, and every article that came
 * from Drafts and has moved on (In Review, or further), newest first. A row
 * is a button that opens the article in the editor; the stage badge says
 * where it is, and an article In Review offers Back to Drafts right here.
 */
import React from 'react';
import { Link } from 'react-router';
import { Loader2, Undo2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { toneClasses } from '@/lib/status';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import OriginChip from '@/components/admin/shared/OriginChip';
import TaxonomyChips from '@/components/admin/shared/TaxonomyChips';
import { ORIGIN_LABELS, STAGE_LABELS, reviewPath } from './draftForm';

/**
 * A stage as a tone, the same way lib/status.js reads the stored statuses:
 * In Review is waiting for a decision (warn), Live is done (ok). A draft, a
 * new one and one that has gone past review need nothing here, so they are
 * grey; the word on the chip says which it is.
 */
export const STAGE_TONE = {
  draft: 'neutral',
  new: 'neutral',
  in_review: 'warn',
  live: 'ok',
  past_review: 'neutral',
};

/** The chip's classes: a tone's border, soft background and text, or a plain outline. */
const stageClass = (tone) => (tone === 'neutral' ? 'border-border' : toneClasses(tone).box);

export function StageBadge({ stage }) {
  const tone = STAGE_TONE[stage] ?? 'neutral';
  return (
    <Badge variant="outline" data-tone={tone} className={`shrink-0 text-xs ${stageClass(tone)}`}>
      {STAGE_LABELS[stage] || stage}
    </Badge>
  );
}

function formatUpdated(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function DraftRow({ draft, selected, busy, onSelect, onBackToDrafts }) {
  return (
    <li
      className={`rounded-lg border p-2 text-sm ${
        selected ? 'border-primary bg-primary/5 dark:bg-primary/10' : 'hover:bg-muted/40'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(draft.id)}
        aria-current={selected ? 'true' : undefined}
        className="w-full text-left"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 font-medium leading-snug line-clamp-2 [overflow-wrap:anywhere]">
            {draft.title}
          </span>
          <StageBadge stage={draft.stage} />
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {ORIGIN_LABELS[draft.origin] || 'Written here'}
          {draft.updatedAt ? ` · ${formatUpdated(draft.updatedAt)}` : ''}
        </span>
        <TaxonomyChips item={draft} showSource={false} className="mt-1" />
      </button>
      {/* Outside the row's button, so the chip is a real link back to the
          Page that sent the draft (a link inside a button is not valid HTML;
          review of #1890). */}
      <OriginChip originRef={draft.originRef} className="mt-1" />
      {draft.stage === 'in_review' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {draft.actions?.backToDrafts && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 text-xs"
              disabled={busy}
              onClick={() => onBackToDrafts(draft)}
              aria-label={`Back to Drafts: ${draft.title}`}
            >
              <Undo2 className="h-3 w-3" />
              Back to Drafts
            </Button>
          )}
          <Link to={reviewPath(draft.id)} className="text-xs underline">
            Open in review
          </Link>
        </div>
      )}
    </li>
  );
}

/**
 * @param {{
 *   drafts: object[],
 *   loading: boolean,
 *   selectedId: string|null,
 *   unsavedNew: boolean,
 *   busy: boolean,
 *   onSelect: (id: string) => void,
 *   onBackToDrafts: (draft: object) => void,
 * }} props
 */
export default function DraftList({
  drafts,
  loading,
  selectedId,
  unsavedNew,
  busy,
  onSelect,
  onBackToDrafts,
}) {
  const inDrafts = drafts.filter((draft) => draft.stage === 'draft').length;
  return (
    // `min-w-0`: on a phone the list is one column of the Page, and a column
    // is as wide as the longest thing in it that cannot wrap. A long "sent
    // from" chip made this card, and the Page, wider than the screen. With
    // this the card stays the screen's width and the chip is cut inside its
    // row, with its whole text on hover (#2064).
    <Card className="min-w-0 lg:sticky lg:top-4 self-start" data-testid="draft-list-card">
      {/* The count is a figure, so it stays on the card, beside the title. */}
      <CardHeading
        title="Drafts"
        titleClassName="text-base"
        badge={
          <span className="text-sm text-muted-foreground">
            ({inDrafts} in Drafts, {drafts.length - inDrafts} moved on)
          </span>
        }
      />
      <CardContent>
        {/* `mb-2`, not `mb-0`: this box has no gap of its own, and on a
            reload the rows are already drawn under this line. 8px is the gap
            the list keeps between its rows. */}
        {loading && (
          <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading drafts…
          </p>
        )}
        {!loading && drafts.length === 0 && !unsavedNew && (
          <p className="mb-0 text-sm text-muted-foreground">
            No drafts yet. Start one with <strong>New draft</strong>, or bring in a markdown file
            with <strong>Paste or upload</strong>.
          </p>
        )}
        <ul className="space-y-2" aria-label="Drafts">
          {unsavedNew && (
            <li className="rounded-lg border border-primary bg-primary/5 p-2 text-sm dark:bg-primary/10">
              <span className="flex items-start justify-between gap-2">
                <span className="font-medium">New draft (not saved yet)</span>
                <StageBadge stage="new" />
              </span>
            </li>
          )}
          {drafts.map((draft) => (
            <DraftRow
              key={draft.id}
              draft={draft}
              selected={draft.id === selectedId}
              busy={busy}
              onSelect={onSelect}
              onBackToDrafts={onBackToDrafts}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
