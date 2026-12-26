/**
 * The Drafts editor's form: each box names the hint drawn under it, so a
 * screen reader reads the hint with the box.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { danglingDescriptions, unnamedLines } from '@/test-utils/hints';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { resetTaxonomyCache } = await import('@/lib/taxonomy');
const { EMPTY_FORM } = await import('./draftForm');
const { default: DraftEditor } = await import('./DraftEditor');

beforeEach(() => {
  getJSON.mockReset();
  getJSON.mockResolvedValue({ value: null });
  resetTaxonomyCache();
});

describe('the Drafts editor', () => {
  it('has each box named the hint under it', async () => {
    const { container } = render(
      <MemoryRouter>
        <DraftEditor
          draft={{ id: 'draft-1', stage: 'draft', actions: { edit: true, save: true } }}
          form={EMPTY_FORM}
          onChange={vi.fn()}
          saveState={{ key: 'saved', label: 'Saved' }}
          dirty={false}
          busy=""
          onSave={vi.fn()}
          onSendToReview={vi.fn()}
          onDelete={vi.fn()}
          onBackToDrafts={vi.fn()}
        />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByLabelText('Kind (what it becomes)')).not.toBeDisabled());
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription(
      'A claim or a number, not a topic.'
    );
    // The Track box sits beside its list of suggestions, and is still tied.
    expect(screen.getByLabelText('Track')).toHaveAccessibleDescription('how-to or build-log');
    expect(screen.getByLabelText('Part')).toHaveAccessibleDescription('n of N');
    expect(screen.getByLabelText('Tags')).toHaveAccessibleDescription(
      'Comma-separated: azure, terraform, docker'
    );
    // A box with no hint names nothing.
    expect(screen.getByLabelText('Subtitle')).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });
});
