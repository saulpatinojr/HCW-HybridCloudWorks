import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Switch } from './switch';

/**
 * The switch's colours are worked out in admin-colour.test.js from four
 * pairs of tokens. These tests hold the switch to those pairs, so the
 * figures there are about the switch as it is drawn.
 */
describe('Switch', () => {
  it('says on or off, and changes when pressed', () => {
    render(<Switch aria-label="Send alerts" />);
    const control = screen.getByRole('switch', { name: 'Send alerts' });
    expect(control).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(control);
    expect(control).toHaveAttribute('aria-checked', 'true');
  });

  it('is a filled ink track when on and a pale, outlined track when off', () => {
    render(<Switch aria-label="Send alerts" />);
    const control = screen.getByRole('switch');
    expect(control).toHaveClass(
      'border-2',
      'data-[state=checked]:bg-primary',
      'data-[state=checked]:border-primary',
      'data-[state=unchecked]:bg-muted',
      'data-[state=unchecked]:border-muted-foreground'
    );
    // No edge that is see-through: the off track needs its outline.
    expect(control).not.toHaveClass('border-transparent');
  });

  it('gives the knob a colour for each state, so it shows on both tracks', () => {
    render(<Switch aria-label="Send alerts" />);
    const knob = screen.getByRole('switch').querySelector('span');
    expect(knob).toHaveClass(
      'data-[state=checked]:bg-primary-foreground',
      'data-[state=unchecked]:bg-muted-foreground'
    );
    // The knob carries its own state, which is what those classes read.
    expect(knob).toHaveAttribute('data-state', 'unchecked');
    fireEvent.click(screen.getByRole('switch'));
    expect(knob).toHaveAttribute('data-state', 'checked');
  });
});
