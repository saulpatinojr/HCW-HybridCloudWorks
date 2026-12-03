/**
 * The pre-publish dialog with a long title.
 *
 * The title is one line, cut with an ellipsis. The dialog lays its parts out
 * in a grid, and a grid cell is never narrower than its content unless it is
 * told it may be (`min-w-0`). Without that, a long title made every part of
 * the dialog as wide as the title, so Cancel and Publish Now were drawn
 * outside the dialog and off the screen: the one button the dialog is for
 * could not be reached.
 *
 * A unit test cannot measure a layout, so this holds the two things the fix
 * is made of: the header may shrink, and the whole title is still there to
 * read. The buttons staying inside the dialog was checked in a browser at
 * 360, 390 and 1440 pixels wide.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import PrePublishModal from './PrePublishModal';

const LONG_TITLE =
  'Example piece with a made-up title that keeps going so that it is far too long for one line of a small dialog and then goes on';

/** The dialog for one made-up piece, ready to publish unless `failures` says otherwise. */
function renderModal({ failures = [], onPublishNow = vi.fn(), onClose = vi.fn() } = {}) {
  render(
    <MemoryRouter>
      <PrePublishModal
        candidate={{ id: 'piece-1', Title: LONG_TITLE }}
        failures={failures}
        autoPostSocial={false}
        onAutoPostSocialChange={vi.fn()}
        onClose={onClose}
        onPublishNow={onPublishNow}
      />
    </MemoryRouter>
  );
  return { onPublishNow, onClose };
}

describe('PrePublishModal with a long title', () => {
  it.each([
    ['ready', []],
    ['blocked', ['Summary is empty.']],
  ])(
    '%s: the title is cut on one line, its header may shrink, and the whole title can be read',
    (_, failures) => {
      renderModal({ failures });

      const line = screen.getByText(LONG_TITLE);
      expect(line).toHaveClass('truncate');
      expect(line).toHaveAttribute('title', LONG_TITLE);
      expect(line.parentElement).toHaveClass('min-w-0');
    }
  );

  it('Publish Now still closes the dialog and publishes the piece it was opened for', () => {
    const { onPublishNow, onClose } = renderModal();

    fireEvent.click(screen.getByRole('button', { name: 'Publish Now' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPublishNow).toHaveBeenCalledWith({ id: 'piece-1', Title: LONG_TITLE });
  });
});
