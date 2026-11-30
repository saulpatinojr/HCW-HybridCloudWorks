import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Input } from './input';

/**
 * The shared text box takes its spoken name (what a screen reader says for
 * it) from its label, never from its placeholder (#1958). An aria-label
 * outranks a visible label, so a placeholder copied into one was read out in
 * place of the label the owner could see.
 */
describe('Input', () => {
  it('is named by its visible label, not by its placeholder', () => {
    render(
      <>
        <label htmlFor="box">Search</label>
        <Input id="box" placeholder="Title…" />
      </>
    );
    const box = screen.getByRole('textbox', { name: 'Search' });
    expect(box).not.toHaveAttribute('aria-label');
  });

  it('keeps an aria-label the caller passes on purpose', () => {
    render(<Input aria-label="Filter shapes" placeholder="Filter shapes…" />);
    expect(screen.getByRole('textbox', { name: 'Filter shapes' })).toBeInTheDocument();
  });

  it('does not turn a placeholder alone into a name', () => {
    render(<Input placeholder="Keyword…" />);
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-label');
  });
});
