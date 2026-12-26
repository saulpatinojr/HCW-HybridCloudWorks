/**
 * "Create an article draft from this note": the button names the line that
 * says why it is switched off, and names nothing once that line is gone.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/lib/brainApi', () => ({ brainApi: { draft: vi.fn() } }));

const { default: DraftFromNote } = await import('./DraftFromNote');

const draw = (props) =>
  render(
    <MemoryRouter>
      <DraftFromNote
        item={{ id: 'note-made-up' }}
        form={{ title: 'Made-up title', body: 'Made-up words.', tags: [] }}
        version={3}
        dirty={false}
        {...props}
      />
    </MemoryRouter>
  );

describe('a draft from a note', () => {
  it('reads "save first" with the button while the note has unsaved changes', () => {
    draw({ dirty: true });
    expect(screen.getByRole('button', { name: 'Create draft' })).toHaveAccessibleDescription(
      'Save the note first to preserve its source version.'
    );
  });

  it('names nothing when the note is saved', () => {
    draw();
    expect(screen.getByRole('button', { name: 'Create draft' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});
