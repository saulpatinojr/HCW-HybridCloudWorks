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
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LiveItemRow from './editor-list/LiveItemRow';
import LivePageRow from './livePages/LivePageRow';
import { PublishedRow, StagedRow } from './published/PublishRows';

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
  ])('%s', (_, row) => {
    render(<MemoryRouter>{row}</MemoryRouter>);
    expect(screen.getByTestId('chips')).toHaveClass('max-w-full');
  });
});
