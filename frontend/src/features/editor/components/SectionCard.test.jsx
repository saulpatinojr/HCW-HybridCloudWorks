/**
 * "Hide section" on a section chip in the full editor (#2064, item 7). It was
 * a button inside a box that called itself a button, so a screen reader and
 * a keyboard met one control inside another, and it stayed invisible until a
 * mouse hovered it, which a touch screen cannot do.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SectionCard, HIDE_BUTTON_CLASS } from './SectionCard';

function renderCard(overrides = {}) {
  const props = {
    section: { title: 'Opening', level: 2 },
    index: 3,
    isSelected: false,
    isTextFrame: true,
    dragHandlers: () => ({ draggable: true }),
    isDragging: false,
    isDraggingOver: false,
    onSelect: vi.fn(),
    onDisable: vi.fn(),
    ...overrides,
  };
  render(<SectionCard {...props} />);
  return props;
}

describe('SectionCard', () => {
  it('puts no control inside another control', () => {
    renderCard();
    const card = screen.getByTestId('section-card');
    expect(card).not.toHaveAttribute('role');
    expect(card).not.toHaveAttribute('tabindex');
    for (const button of screen.getAllByRole('button')) {
      expect(button.querySelector('button, [role="button"]')).toBeNull();
      expect(button.parentElement.closest('button, [role="button"]')).toBeNull();
    }
  });

  it('selects the section from its own button, and hides it from the other', () => {
    const props = renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Opening/ }));
    expect(props.onSelect).toHaveBeenCalledWith(3);
    expect(props.onDisable).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Hide section' }));
    expect(props.onDisable).toHaveBeenCalledWith(3);
    expect(props.onSelect).toHaveBeenCalledTimes(1);
  });

  it('says which section is selected', () => {
    renderCard({ isSelected: true });
    expect(screen.getByRole('button', { name: /Opening/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows Hide section on a touch screen, and on the chip’s hover or focus with a mouse', () => {
    renderCard();
    const hide = screen.getByRole('button', { name: 'Hide section' });
    expect(hide.className).toBe(HIDE_BUTTON_CLASS);
    // Hidden only where the pointer can hover; never hidden outright.
    const hidden = hide.className.split(/\s+/).filter((c) => /(^|:)opacity-0$/.test(c));
    expect(hidden).toEqual(['pointer-fine:opacity-0']);
    expect(hide).toHaveClass(
      'pointer-fine:group-hover:opacity-100',
      'pointer-fine:group-focus-within:opacity-100'
    );
    // The hover rule needs a parent marked `group`.
    expect(hide.closest('.group')).toBe(screen.getByTestId('section-card'));
  });
});
