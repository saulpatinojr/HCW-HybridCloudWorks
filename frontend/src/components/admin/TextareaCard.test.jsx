/**
 * The review boards' text card names the note under its box as the box's
 * description (`aria-describedby`), so a screen reader reads it with the box.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { TextareaCard } from './ReviewBoardShell';

const noop = () => {};

describe('the text card and its note', () => {
  it('describes the box by the note under it', () => {
    render(
      <TextareaCard
        title="Steps"
        value=""
        onChange={noop}
        ariaLabel="Steps, one per line"
        help="One step per line"
      />
    );
    expect(screen.getByLabelText('Steps, one per line')).toHaveAccessibleDescription(
      'One step per line'
    );
  });

  it('gives each card its own note', () => {
    render(
      <>
        <TextareaCard title="A" value="" onChange={noop} ariaLabel="First" help="First note" />
        <TextareaCard title="B" value="" onChange={noop} ariaLabel="Second" help="Second note" />
      </>
    );
    expect(screen.getByLabelText('First')).toHaveAccessibleDescription('First note');
    expect(screen.getByLabelText('Second')).toHaveAccessibleDescription('Second note');
  });

  it('names no line when there is no note', () => {
    render(<TextareaCard title="Outcome" value="" onChange={noop} ariaLabel="Outcome lines" />);
    expect(screen.getByLabelText('Outcome lines')).not.toHaveAttribute('aria-describedby');
  });
});
