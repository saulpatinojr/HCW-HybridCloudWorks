/**
 * A row keeps its chips inside itself.
 *
 * The chips beside a row's title (kind, idea origin, and "sent from" when
 * another Page sent the piece) are a shared part. The "sent from" chip is one
 * line and may be long: it names the Page and the record. Left to its own
 * width, the group of chips was as wide as that line, so on a phone it pushed
 * the row, and the Page, past the side of the screen, and on a desktop it ran
 * under the row's buttons.
 *
 * Each row here tells the group it may be no wider than the row
 * (`max-w-full`). The shared chip already cuts itself with an ellipsis once
 * something limits it, and keeps its whole text in its `title`. A unit test
 * cannot measure a layout, so this holds that each row passes the limit on;
 * the widths were measured in a browser at 360, 390 and 1440 pixels.
 *
 * Not covered here, because neither is exported on its own: the draft row
 * inside the Editor list and the full editor's header. Both pass the same
 * class and were measured in the browser.
 *
 * The Review Queue's card and the Drafts list were added for #2064. The
 * Queue's card passes the same limit on, and from 640 pixels up, where its
 * text sits beside the picture, that column may also be narrower than its
 * content (`min-w-0`); without it the chip ran 74 pixels past the card at 700
 * wide. Drafts differs: its "sent from"
 * chip is drawn on its own under the row, and what let it widen the Page on
 * a phone was the list's card, which was as wide as its longest chip. So the
 * card is told it may be narrower than its content (`min-w-0`). Both were
 * measured with a made-up 90-character chip at 360 and 390 pixels. The same
 * chip on an open draft's "Started for" line is held in DraftsPage.test.jsx.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import DraftList from './drafts/DraftList';
import LiveItemRow from './editor-list/LiveItemRow';
import LivePageRow from './livePages/LivePageRow';
import { PublishedRow, StagedRow } from './published/PublishRows';
import { QueueItemCard } from './queue/QueueList';

// The shared chips, stood in for by an element that shows what it was given.
vi.mock('@/components/admin/shared/TaxonomyChips', () => ({
  default: ({ className }) => <span data-testid="chips" className={className} />,
}));

/** One made-up live piece. */
const item = {
  id: 'piece-1',
  __source: 'content',
  Title: 'Example piece',
  contentStatus: 'published',
  Live: true,
  cloudProvider: 'Azure',
  slug: 'example-piece',
  curatedSubpagePath: '/azure/blog/example-piece',
};

const images = { withImageOverride: (row) => row };
const workflow = { publishingId: '', validatingId: '' };
const transcript = { queuingTranscriptId: '' };
const nothing = () => {};

describe('a Pipeline row keeps its chips inside itself', () => {
  it.each([
    [
      'the Editor list’s live row',
      <LiveItemRow key="row" item={item} onArchive={nothing} onUnpublish={nothing} actionId="" />,
    ],
    [
      'the Live Pages row',
      <LivePageRow key="row" item={item} archiving={false} onArchive={nothing} />,
    ],
    [
      'the Publish page’s staged row',
      <StagedRow
        key="row"
        item={item}
        images={images}
        workflow={workflow}
        isItemLive={() => false}
        imagesOpen={false}
        onToggleImages={nothing}
        onReview={nothing}
      />,
    ],
    [
      'the Publish page’s live row',
      <PublishedRow
        key="row"
        blog={item}
        slugOpen={false}
        onToggleSlug={nothing}
        onSlugApplied={nothing}
        transcript={transcript}
      />,
    ],
    [
      'the Review Queue’s card',
      <QueueItemCard
        key="row"
        item={{ ...item, contentStatus: 'inspected', Live: false }}
        statusFilter="needs_review"
        actionLoading={{}}
        actionError={{}}
        handleApprove={nothing}
        handleReject={nothing}
        handleReinspect={nothing}
        handleRestore={nothing}
        handlePermanentDelete={nothing}
        navigate={nothing}
        toggleSelected={nothing}
      />,
    ],
  ])('%s', (_, row) => {
    render(<MemoryRouter>{row}</MemoryRouter>);
    expect(screen.getByTestId('chips')).toHaveClass('max-w-full');
  });
});

describe('the Review Queue’s card keeps a long “sent from” chip inside itself beside its picture', () => {
  it('lets the column of text be narrower than its longest chip', () => {
    render(
      <MemoryRouter>
        <QueueItemCard
          item={{ ...item, contentStatus: 'inspected', Live: false }}
          statusFilter="needs_review"
          actionLoading={{}}
          actionError={{}}
          handleApprove={nothing}
          handleReject={nothing}
          handleReinspect={nothing}
          handleRestore={nothing}
          handlePermanentDelete={nothing}
          navigate={nothing}
          toggleSelected={nothing}
        />
      </MemoryRouter>
    );
    const column = screen.getByTestId('queue-item-body');
    expect(column).toHaveClass('min-w-0');
    // The chips are inside that column, so its limit is the one they get.
    expect(column).toContainElement(screen.getByTestId('chips'));
  });
});

describe('the Drafts list keeps a long “sent from” chip inside its row', () => {
  /** One made-up draft that another Page started, with a long record name. */
  const draft = {
    id: 'd1',
    title: 'Example draft',
    stage: 'draft',
    origin: 'drafts',
    actions: {},
    originRef: {
      page: 'ambassador',
      id: 'program-example',
      part: null,
      label: 'Example Program with a made-up name that runs on and on so the chip is long',
    },
  };

  it('lets the list’s card be narrower than its longest chip', () => {
    render(
      <MemoryRouter>
        <DraftList
          drafts={[draft]}
          loading={false}
          selectedId={null}
          onSelect={nothing}
          onBackToDrafts={nothing}
        />
      </MemoryRouter>
    );
    expect(screen.getByTestId('draft-list-card')).toHaveClass('min-w-0');
    // The chip is still a link with its whole text in its hover text, so
    // nothing is lost when it is cut.
    const chip = screen.getByRole('link', { name: /^Ambassador · Example Program/ });
    expect(chip).toHaveAttribute('title', `Sent from Ambassador: ${draft.originRef.label}`);
    expect(chip).toHaveClass('max-w-full');
  });
});
