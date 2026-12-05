/**
 * The shared dialog on a phone and with a long title (#2064, comment of
 * 2026-12-03): the box touched both edges of the screen, a long title ran up
 * to the close (X) button, and a title that wrapped had its lines squeezed
 * together.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './dialog';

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

/**
 * Focus after Escape (#2064). Radix puts focus back on its own Trigger, and
 * nowhere when a dialog is opened from state, so a keyboard user was left at
 * the top of the page. The shared dialog now returns focus to the opener.
 */
function StateDialog({ openerGone = false, onCloseAutoFocus }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      {!openerGone && (
        <button type="button" onClick={() => setOpen(true)}>
          Open from state
        </button>
      )}
      <button type="button">Somewhere else</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
          <DialogTitle>Made-up dialog</DialogTitle>
          <DialogDescription>Made-up words.</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}

function openWith(name) {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

async function pressEscape() {
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  fireEvent.keyDown(document.activeElement, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('the shared dialog returns focus when it closes', () => {
  it('to the button that opened it from state', async () => {
    render(<StateDialog />);
    const opener = openWith('Open from state');
    await pressEscape();
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('to the opener under the development checks, which run effects twice', async () => {
    render(
      <React.StrictMode>
        <StateDialog />
      </React.StrictMode>
    );
    const opener = openWith('Open from state');
    await pressEscape();
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('to its own Trigger, as before', async () => {
    render(
      <Dialog>
        <DialogTrigger>Open with a trigger</DialogTrigger>
        <DialogContent>
          <DialogTitle>Made-up dialog</DialogTitle>
          <DialogDescription>Made-up words.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const trigger = openWith('Open with a trigger');
    await pressEscape();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('where the caller sends it, when the caller handles the close itself', async () => {
    const onCloseAutoFocus = (event) => {
      event.preventDefault();
      screen.getByRole('button', { name: 'Somewhere else' }).focus();
    };
    render(<StateDialog onCloseAutoFocus={onCloseAutoFocus} />);
    openWith('Open from state');
    await pressEscape();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Somewhere else' })).toHaveFocus()
    );
  });

  it('nowhere, without failing, when the opener has left the page', async () => {
    const { rerender } = render(<StateDialog />);
    const opener = openWith('Open from state');
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    // The opener was remembered; now it leaves the page while the dialog is open.
    rerender(<StateDialog openerGone />);
    expect(opener.isConnected).toBe(false);
    const focusOpener = vi.spyOn(opener, 'focus');
    await pressEscape();
    // Let the close finish: the gone opener is not focused and nothing throws.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(focusOpener).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
  });
});

describe('the shared dialog passes its box to a caller’s ref', () => {
  function WithRef({ refValue, open }) {
    return (
      <Dialog open={open}>
        <DialogContent ref={refValue}>
          <DialogTitle>Made-up title</DialogTitle>
          <DialogDescription>Made-up words.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
  }

  it('runs the clean-up a callback ref returns when the box goes', () => {
    const cleanup = vi.fn();
    const seen = [];
    const ref = (node) => {
      seen.push(node);
      return cleanup;
    };
    const { rerender } = render(<WithRef refValue={ref} open />);
    expect(seen[0]).toBe(screen.getByRole('dialog'));
    rerender(<WithRef refValue={ref} open={false} />);
    expect(cleanup).toHaveBeenCalledTimes(1);
    // With a clean-up returned, React does not call the ref again with null.
    expect(seen).not.toContain(null);
  });

  it('fills an object ref and empties it when the box goes', () => {
    const ref = React.createRef();
    const { rerender } = render(<WithRef refValue={ref} open />);
    expect(ref.current).toBe(screen.getByRole('dialog'));
    rerender(<WithRef refValue={ref} open={false} />);
    expect(ref.current).toBeNull();
  });
});
