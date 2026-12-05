/**
 * The shared dialog on a phone and with a long title (#2064, comment of
 * 2026-12-03): the box touched both edges of the screen, a long title ran up
 * to the close (X) button, and a title that wrapped had its lines squeezed
 * together.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';

function renderDialog(contentClass) {
  render(
    <Dialog open>
      <DialogContent className={contentClass}>
        <DialogTitle>A made-up title that is long enough to wrap onto a second line</DialogTitle>
        <DialogDescription>Made-up words.</DialogDescription>
      </DialogContent>
    </Dialog>
  );
  return screen.getByRole('dialog');
}

describe('the shared dialog', () => {
  it('keeps a gutter on each side of a phone screen', () => {
    const dialog = renderDialog();
    expect(dialog).toHaveClass('w-[calc(100%-2rem)]', 'max-w-lg', 'rounded-lg');
    expect(dialog).not.toHaveClass('w-full');
  });

  it('lets a caller choose its own width', () => {
    expect(renderDialog('w-[90vw]')).not.toHaveClass('w-[calc(100%-2rem)]');
  });

  it('keeps the title clear of the close button, with room between wrapped lines', () => {
    renderDialog();
    const title = screen.getByRole('heading');
    expect(title).toHaveClass('pr-6', 'leading-snug', 'break-words');
    expect(title).not.toHaveClass('leading-none');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('right-4', 'top-4');
  });
});
