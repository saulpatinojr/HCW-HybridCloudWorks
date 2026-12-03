/**
 * Long text stays inside its card on Frameworks and Coder Corner (#1951).
 *
 * Two things were measured in a browser at 360, 390 and 1440 pixels wide and
 * are held here, as far as a unit test can hold a layout:
 *
 *   - A card tells the shared chips (kind, idea origin, and "sent from" when
 *     another Page sent the piece) that they may be no wider than the card
 *     (`max-w-full`). The "sent from" chip is one line and may be long;
 *     without the limit the card's edge cut it mid-letter, where the chip's
 *     own ellipsis and `title` should.
 *   - A title that is cut to two lines keeps the whole of it in its `title`.
 *
 * Listen & Learn's long titles are held beside its own parts, in
 * components/admin/listen-and-learn/longTitles.test.jsx.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CoderCornerReviewBoard } from '@/components/admin/CoderCornerReviewBoard';
import { FrameworkCard } from './FrameworksPage';

// The shared chips, stood in for by an element that shows what it was given.
vi.mock('@/components/admin/shared/TaxonomyChips', () => ({
  default: ({ className }) => <span data-testid="chips" className={className} />,
}));

const LONG =
  'Example title of about one hundred characters, written only to see where a long line is cut or wraps';

/** One made-up piece waiting for review. */
const piece = { id: 'piece-1', Title: LONG, contentStatus: 'inspected', 'Cloud Provider': 'Azure' };

const nothing = () => {};
const actions = {
  statusFilter: 'needs_review',
  handleApprove: nothing,
  handleReject: nothing,
  handleRestore: nothing,
  navigate: nothing,
};

describe('a card keeps its chips inside itself', () => {
  it.each([
    ['the Frameworks card', <FrameworkCard key="card" item={piece} {...actions} />],
    ['the Coder Corner card', <CoderCornerReviewBoard key="card" item={piece} {...actions} />],
  ])('%s', (_, card) => {
    render(<MemoryRouter>{card}</MemoryRouter>);
    expect(screen.getByTestId('chips')).toHaveClass('max-w-full');
  });
});

describe('a title that is cut keeps the whole of it on hover', () => {
  it.each([
    ['the Frameworks card', <FrameworkCard key="card" item={piece} {...actions} />],
    ['the Coder Corner card', <CoderCornerReviewBoard key="card" item={piece} {...actions} />],
  ])('%s', (_, card) => {
    render(<MemoryRouter>{card}</MemoryRouter>);
    expect(screen.getByRole('heading', { name: LONG })).toHaveAttribute('title', LONG);
  });
});
