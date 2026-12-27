/**
 * The Forge Studio's brief and queue forms: each box names the hint drawn
 * under it, so a screen reader reads the hint with the box.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { danglingDescriptions, unnamedLines } from '@/test-utils/hints';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const { resetTaxonomyCache } = await import('@/lib/taxonomy');
const { EMPTY_BRIEF } = await import('./brief');
const { EMPTY_QUEUE_FORM } = await import('./queueModel');
const { default: BriefTab } = await import('./BriefTab');
const { QueueFields } = await import('./QueueTab');

const session = {
  brief: EMPTY_BRIEF,
  title: '',
  setBrief: vi.fn(),
  setBriefFields: vi.fn(),
  setTitle: vi.fn(),
  doc: null,
};

beforeEach(() => {
  getJSON.mockReset();
  getJSON.mockResolvedValue({ value: null });
  resetTaxonomyCache();
});

/** The pickers read the taxonomy; wait for it so nothing updates after the test. */
const settled = () =>
  waitFor(() => expect(screen.getByLabelText('Kind (what it becomes)')).not.toBeDisabled());

describe('the brief form', () => {
  it('has each box named the hint under it', async () => {
    const { container } = render(<BriefTab session={session} onBack={vi.fn()} onNext={vi.fn()} />);
    await settled();
    expect(screen.getByLabelText('Working title')).toHaveAccessibleDescription(
      'The draft is created with this title; the AI can suggest better ones later.'
    );
    expect(screen.getByLabelText('Must cover')).toHaveAccessibleDescription(
      'One per line or comma-separated.'
    );
    expect(screen.getByLabelText('SEO keywords')).toHaveAccessibleDescription(
      "Comma-separated; the first ten become the draft's tags."
    );
    // A box with no hint names nothing.
    expect(screen.getByLabelText('Objective')).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });
});

describe('the queue form', () => {
  it('names the hint for one entry', async () => {
    const { container } = render(
      <QueueFields form={EMPTY_QUEUE_FORM} setField={vi.fn()} many={false} />
    );
    await settled();
    expect(screen.getByLabelText('Must cover')).toHaveAccessibleDescription(
      'One per line or comma-separated.'
    );
    expect(screen.getByLabelText('Objective')).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });

  it('names the "blank leaves it" line on every box when several entries are chosen', async () => {
    const { container } = render(<QueueFields form={EMPTY_QUEUE_FORM} setField={vi.fn()} many />);
    await settled();
    for (const label of ['Objective', 'Key message', 'Must cover', 'Related campaign']) {
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
        'Blank leaves each entry as it is.'
      );
    }
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });
});
