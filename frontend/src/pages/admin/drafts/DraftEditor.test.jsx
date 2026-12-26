/**
 * The Drafts editor names each hint as its box's description
 * (`aria-describedby`), so a screen reader reads the hint with the box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(async () => ({ value: null })) }));

const { default: DraftEditor } = await import('./DraftEditor');
const { EMPTY_FORM } = await import('./draftForm');
const { expectEveryHintNamed } = await import('@/components/admin/shared/describedByChecks');

const noop = () => {};
const draw = () =>
  render(
    <MemoryRouter>
      <DraftEditor
        draft={{ id: 'draft-1', stage: 'draft', actions: { edit: true, save: true } }}
        form={{ ...EMPTY_FORM }}
        onChange={noop}
        saveState={{}}
        dirty={false}
        busy=""
        onSave={noop}
        onSendToReview={noop}
        onDelete={noop}
        onBackToDrafts={noop}
      />
    </MemoryRouter>
  );

describe('the Drafts editor and its hints', () => {
  it('describes each box that has a hint by that hint', () => {
    draw();
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription(
      'A claim or a number, not a topic.'
    );
    expect(screen.getByLabelText('Track')).toHaveAccessibleDescription('how-to or build-log');
    expect(screen.getByLabelText('Part')).toHaveAccessibleDescription('n of N');
    expect(screen.getByLabelText('Tags')).toHaveAccessibleDescription(
      'Comma-separated: azure, terraform, docker'
    );
  });

  it('leaves no hint that no box names', () => {
    const { container } = draw();
    expectEveryHintNamed(container, { atLeast: 4 });
  });

  it('names no line on a box that has no hint', () => {
    draw();
    expect(screen.getByLabelText('Subtitle')).not.toHaveAttribute('aria-describedby');
  });
});
