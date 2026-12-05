/**
 * Header chips with text that comes from the record (#2064, item 23): a long
 * provider, language, board or kind name pushed the review pages past a
 * phone's edge. Each is now cut with "…" at a set width, never wider than its
 * line, with the whole text kept on hover.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import CutBadge, { CUT_CHIP_WIDTH } from './CutBadge';
import TaxonomyChips from './TaxonomyChips';
import { ProviderHeader } from '../blog-review/BlogReviewHeader';
import { CoderCornerReviewBoard } from '../CoderCornerReviewBoard';

const LONG = 'A made-up provider name that keeps going well past any phone screen';

vi.mock('./useTaxonomy', () => ({
  useTaxonomy: () => ({
    taxonomy: {
      kinds: [{ id: 'article', label: LONG }],
      ideaOrigins: [{ id: 'manual', label: LONG }],
    },
  }),
}));

/** The chip that holds `text`, and the box inside it that draws the "…". */
function chipFor(text) {
  const [inner] = screen.getAllByText(text);
  return { inner, chip: inner.parentElement };
}

function expectCut(text) {
  const { inner, chip } = chipFor(text);
  expect(inner).toHaveClass('truncate', 'min-w-0');
  expect(chip.className).toMatch(/max-w-\[min\(100%,16rem\)\]|max-w-full/);
  expect(chip.closest('[title]')).toHaveAttribute('title', expect.stringContaining(text));
}

describe('CutBadge', () => {
  it('cuts its text at a set width and keeps the whole text on hover', () => {
    render(<CutBadge variant="outline" text={LONG} />);
    const { inner, chip } = chipFor(LONG);
    expect(inner).toHaveClass('truncate');
    expect(chip).toHaveClass(CUT_CHIP_WIDTH, 'min-w-0');
    expect(chip).toHaveAttribute('title', LONG);
  });
});

describe('header chips on the review pages', () => {
  it('cuts the kind and idea origin chips', () => {
    render(
      <MemoryRouter>
        <TaxonomyChips item={{ kind: 'article', ideaOrigin: 'manual' }} showSource={false} />
      </MemoryRouter>
    );
    for (const inner of screen.getAllByText(LONG)) {
      expect(inner).toHaveClass('truncate');
      expect(inner.parentElement).toHaveClass(CUT_CHIP_WIDTH);
    }
  });

  it('cuts the blog review board’s provider chip, and lets its row wrap', () => {
    render(
      <MemoryRouter>
        <ProviderHeader
          blog={{ kind: 'article', ideaOrigin: 'manual' }}
          view={{ title: 'Made-up post', hasProvider: true, selectedProvider: LONG }}
          state={{ providerPickerOpen: false, providerSaving: false }}
          onTogglePicker={vi.fn()}
          onSelectProvider={vi.fn()}
        />
      </MemoryRouter>
    );
    expectCut(LONG);
    expect(screen.getByTestId('review-header-chips')).toHaveClass('flex-wrap');
    expect(screen.getByTestId('review-header-chips').parentElement).toHaveClass('min-w-0');
  });

  it('cuts the Coder Corner card’s provider and language chips', () => {
    const language = 'A made-up language name that is far too long to fit';
    render(
      <MemoryRouter>
        <CoderCornerReviewBoard
          item={{ id: 'c1', title: 'Made-up snippet', 'Cloud Provider': LONG, language }}
          statusFilter="needs_review"
          isLoading={false}
          handleApprove={vi.fn()}
          handleReject={vi.fn()}
          handleRestore={vi.fn()}
        />
      </MemoryRouter>
    );
    expectCut(language);
    // The provider shows as a chip; the kind and origin chips also hold LONG.
    expect(screen.getByTitle(LONG)).toHaveClass(CUT_CHIP_WIDTH);
  });
});
