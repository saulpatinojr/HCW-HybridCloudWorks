/**
 * The draft writer's request form: its button names "Save your changes
 * first." while that line is drawn, and names nothing once it is gone.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/hooks/useBrainAccess', () => ({
  useBrainAccess: () => ({ enabled: false, aiEnabled: false }),
}));

const { default: DraftWriterCard } = await import('./DraftWriterCard');

const noop = () => {};
const draw = (dirty) =>
  render(
    <DraftWriterCard
      draft={{ fields: { title: 'Made-up title', body: '' } }}
      body=""
      dirty={dirty}
      busy={false}
      running={null}
      error={null}
      story={{ url: '', answers: {}, noteIds: [], sent: true }}
      onStory={noop}
      pasted=""
      onPasted={noop}
      onRun={noop}
      onAction={noop}
      onBody={noop}
      onRefresh={noop}
    />
  );
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Write from a link' }));

describe('the draft writer form', () => {
  it('reads "save first" with the Write button while the draft has unsaved changes', () => {
    draw(true);
    open();
    expect(screen.getByRole('button', { name: 'Write the draft' })).toHaveAccessibleDescription(
      'Save your changes first.'
    );
  });

  it('names nothing when the draft is saved', () => {
    draw(false);
    open();
    expect(screen.getByRole('button', { name: 'Write the draft' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});
