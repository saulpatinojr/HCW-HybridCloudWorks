/**
 * Ask my brain: the question box names the line that says where its text
 * goes, so a screen reader reads that line with the box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/lib/brainApi', () => ({ brainApi: { ask: vi.fn() } }));

const { default: AskPanel } = await import('./AskPanel');

describe('Ask my brain', () => {
  it('reads where the text goes with the question box', () => {
    render(
      <MemoryRouter>
        <AskPanel enabled onSaveNote={() => {}} context={null} />
      </MemoryRouter>
    );
    expect(screen.getByLabelText('Your question')).toHaveAccessibleDescription(
      'Relevant excerpts go to your configured Foundry model only when you ask.'
    );
  });
});
