/**
 * The confirm step for deleting a piece. What must hold: it lists what still
 * points at the piece, Delete waits for that list but never for ever, a list
 * that cannot be read is said and does not stop the delete, and with no piece
 * it is the plain confirm dialog.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const {
  default: DeletePieceModal,
  CHECKING,
  COULD_NOT_CHECK,
  LEFT_BEHIND,
  NOTHING_POINTS,
  READ_WAIT_MS,
} = await import('./DeletePieceModal');

const onConfirm = vi.fn();
const show = (props = {}) =>
  render(
    <DeletePieceModal
      open
      contentId="piece-1"
      title="Delete this example?"
      description="It is removed for good."
      confirmLabel="Delete"
      onConfirm={onConfirm}
      onCancel={vi.fn()}
      {...props}
    />
  );
const deleteButton = () => screen.getByRole('button', { name: 'Delete' });
const empty = (id) => ({ id, read: true, rows: [], more: false });
const POSTS = {
  id: 'social',
  read: true,
  more: false,
  rows: [{ id: 'post-1', title: 'Example post', status: 'scheduled', date: '2027-01-05' }],
};

beforeEach(() => {
  getJSON.mockReset();
  onConfirm.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('DeletePieceModal', () => {
  it('waits for the list, then names what is left behind and lets the owner decide', async () => {
    let land;
    getJSON.mockReturnValue(new Promise((resolve) => (land = resolve)));
    show();
    expect(screen.getByRole('status')).toHaveTextContent(CHECKING);
    expect(deleteButton()).toBeDisabled();
    await act(async () => land({ sources: [POSTS, empty('newsletter')] }));
    expect(screen.getByText(LEFT_BEHIND)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Example post' })).toBeInTheDocument();
    fireEvent.click(deleteButton());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('says so when nothing points at the piece', async () => {
    getJSON.mockResolvedValue({ sources: [empty('social')] });
    show();
    expect(await screen.findByText(NOTHING_POINTS)).toBeInTheDocument();
    expect(deleteButton()).toBeEnabled();
  });

  it('names a place that was not read and never says nothing points at the piece', async () => {
    getJSON.mockResolvedValue({ sources: [empty('social'), { id: 'newsletter', read: false }] });
    show();
    expect(await screen.findByText(/^Not read: Newsletters\./)).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_POINTS)).toBeNull();
    expect(deleteButton()).toBeEnabled();
  });

  it.each([
    ['a failed read', new Error('example server text'), COULD_NOT_CHECK],
    [
      'an older server',
      Object.assign(new Error('x failed with HTTP 404. Try again.'), { status: 404 }),
      'This list needs the next server update. You can still delete it.',
    ],
  ])('says so after %s, and the delete still works', async (_name, error, text) => {
    getJSON.mockRejectedValue(error);
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/example server text/)).toBeNull();
    fireEvent.click(deleteButton());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('stops waiting for an answer that never comes', async () => {
    vi.useFakeTimers();
    getJSON.mockReturnValue(new Promise(() => {}));
    show();
    await act(async () => vi.advanceTimersByTimeAsync(READ_WAIT_MS));
    expect(screen.getByText(COULD_NOT_CHECK)).toBeInTheDocument();
    expect(deleteButton()).toBeEnabled();
  });

  it('is the plain confirm dialog without a piece, and reads nothing while closed', () => {
    const { unmount } = show({ contentId: undefined, preview: <p>Example preview</p> });
    expect(screen.getByText('Example preview')).toBeInTheDocument();
    expect(deleteButton()).toBeEnabled();
    unmount();
    show({ open: false });
    expect(getJSON).not.toHaveBeenCalled();
  });
});
