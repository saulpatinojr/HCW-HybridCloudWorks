import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { resetTaxonomyCache } = await import('@/lib/taxonomy');
const { default: TaxonomyPicker, WHY_IT_MATTERS } = await import('./TaxonomyPicker');
const { default: TaxonomyChips } = await import('./TaxonomyChips');

beforeEach(() => {
  getJSON.mockReset();
  resetTaxonomyCache();
});

describe('TaxonomyPicker', () => {
  it('offers the enabled entries, explains the chosen one, and says why it matters', async () => {
    getJSON.mockResolvedValue({
      value: {
        kinds: [
          { id: 'article', label: 'Article', description: 'A written piece.', enabled: true },
          { id: 'haiku', label: 'Haiku', description: 'Seventeen syllables.', enabled: false },
        ],
        ideaOrigins: [
          { id: 'manual', label: 'Manually entered', description: 'Typed in.', enabled: true },
        ],
      },
    });
    const onChange = vi.fn();
    render(<TaxonomyPicker kind="article" ideaOrigin="manual" onChange={onChange} />);

    const kind = screen.getByLabelText('Kind (what it becomes)');
    await waitFor(() => expect(kind).not.toBeDisabled());
    expect(screen.getByRole('option', { name: 'Article' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Haiku' })).not.toBeInTheDocument();
    expect(screen.getByText('A written piece.')).toBeInTheDocument();
    expect(screen.getByText(WHY_IT_MATTERS)).toBeInTheDocument();
    // Each pull-down names the line under it as its description, so a screen
    // reader reads what the chosen entry means with the pull-down.
    // The sentence under both is about both, so each reads it after its own line.
    expect(kind).toHaveAccessibleDescription(`A written piece. ${WHY_IT_MATTERS}`);
    expect(screen.getByLabelText('Idea origin (how it started)')).toHaveAccessibleDescription(
      `Typed in. ${WHY_IT_MATTERS}`
    );

    fireEvent.change(screen.getByLabelText('Idea origin (how it started)'), {
      target: { value: 'manual' },
    });
    expect(onChange).toHaveBeenCalledWith({ kind: 'article', ideaOrigin: 'manual' });
  });

  it('names the shared sentence only where it is drawn', async () => {
    getJSON.mockResolvedValue({
      value: {
        kinds: [
          { id: 'article', label: 'Article', description: 'A written piece.', enabled: true },
        ],
        // No description: this pull-down has only the shared sentence to name.
        ideaOrigins: [{ id: 'manual', label: 'Manually entered', enabled: true }],
      },
    });
    const view = (props) => (
      <TaxonomyPicker kind="article" ideaOrigin="manual" onChange={() => {}} {...props} />
    );
    const { rerender } = render(view());
    const kind = screen.getByLabelText('Kind (what it becomes)');
    const origin = screen.getByLabelText('Idea origin (how it started)');
    await waitFor(() => expect(kind).not.toBeDisabled());
    expect(origin).toHaveAccessibleDescription(WHY_IT_MATTERS);

    rerender(view({ showWhy: false }));
    expect(kind).toHaveAccessibleDescription('A written piece.');
    expect(origin).not.toHaveAttribute('aria-describedby');

    // The compact row draws neither line, so it names neither.
    rerender(view({ compact: true }));
    expect(kind).not.toHaveAttribute('aria-describedby');
    expect(origin).not.toHaveAttribute('aria-describedby');
  });

  it('falls back to the defaults when the taxonomy cannot be read', async () => {
    getJSON.mockRejectedValue(new Error('offline'));
    render(<TaxonomyPicker kind="tutorial" ideaOrigin="rss-feed" onChange={() => {}} />);
    const kind = screen.getByLabelText('Kind (what it becomes)');
    await waitFor(() => expect(kind).not.toBeDisabled());
    expect(kind).toHaveValue('tutorial');
    expect(screen.getByRole('option', { name: 'Audiobook chapter' })).toBeInTheDocument();
  });

  it('shows a stored id the lists no longer offer, named, rather than changing it', async () => {
    getJSON.mockResolvedValue({ value: null });
    render(<TaxonomyPicker kind="retired-kind" ideaOrigin="manual" onChange={() => {}} />);
    await waitFor(() => expect(screen.getByLabelText('Kind (what it becomes)')).not.toBeDisabled());
    expect(screen.getByRole('option', { name: 'retired-kind (disabled)' })).toBeInTheDocument();
    // No line of its own is drawn for an entry the lists do not have, so the
    // pull-down names only the sentence it shares with the other one.
    expect(screen.getByLabelText('Kind (what it becomes)')).toHaveAccessibleDescription(
      WHY_IT_MATTERS
    );
  });
});

describe('TaxonomyChips', () => {
  it('labels the stored classification, and derives one for a record that predates it', async () => {
    getJSON.mockResolvedValue({ value: null });
    render(
      <>
        <TaxonomyChips item={{ kind: 'social-post', ideaOrigin: 'conference' }} />
        <TaxonomyChips item={{ type: 'framework', source: 'rss' }} />
      </>
    );
    await waitFor(() => expect(screen.getByText('Social post')).toBeInTheDocument());
    expect(screen.getByText('Conference or event')).toBeInTheDocument();
    expect(screen.getByText('Reference guide')).toBeInTheDocument();
    expect(screen.getByText('RSS or external feed')).toBeInTheDocument();
  });
});
