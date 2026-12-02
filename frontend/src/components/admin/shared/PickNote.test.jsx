/**
 * PickNote, the line under a field that says what the last pick did (#1984).
 * What must hold: it is a status region that is on the page even when it has
 * nothing to say; it carries the id the form gives it, so a Pick button can
 * be described by it; and the form's own spacing is added to its grey, small
 * text.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PickNote from './PickNote';

describe('PickNote', () => {
  it('is on the page, as an empty status region, before there is anything to say', () => {
    render(<PickNote id="a-note">{''}</PickNote>);
    const note = screen.getByRole('status');
    expect(note).toBeEmptyDOMElement();
    expect(note).toHaveAttribute('id', 'a-note');
  });

  it('says the words it is given, in the small secondary grey', () => {
    render(<PickNote id="a-note">Filled from a live piece: link.</PickNote>);
    const note = screen.getByRole('status');
    expect(note).toHaveTextContent('Filled from a live piece: link.');
    expect(note).toHaveClass('text-xs', 'text-muted-foreground');
  });

  it('has no gap under it, empty or not, so every form that uses it is spaced the same way', () => {
    // The site puts a gap under every paragraph; `mb-0` takes it back here, once.
    const { rerender } = render(<PickNote id="a-note">{''}</PickNote>);
    expect(screen.getByRole('status')).toHaveClass('mb-0');
    rerender(<PickNote id="a-note">Filled from a live piece: link.</PickNote>);
    expect(screen.getByRole('status')).toHaveClass('mb-0');
  });

  it('adds the form’s own spacing', () => {
    render(
      <PickNote id="a-note" className="mt-1 empty:mt-0">
        Words
      </PickNote>
    );
    expect(screen.getByRole('status')).toHaveClass('mt-1', 'empty:mt-0', 'text-xs');
  });

  it('describes the button that is pointed at it', () => {
    render(
      <>
        <button type="button" aria-describedby="a-note">
          Pick
        </button>
        <PickNote id="a-note">Left as you had it: title.</PickNote>
      </>
    );
    expect(screen.getByRole('button', { name: 'Pick' })).toHaveAccessibleDescription(
      'Left as you had it: title.'
    );
  });
});
