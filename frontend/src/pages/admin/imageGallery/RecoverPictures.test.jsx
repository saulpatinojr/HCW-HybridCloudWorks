import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import RecoverPictures from './RecoverPictures';

const postJSON = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ postJSON, getJSON: vi.fn(), sendJSON: vi.fn() }));

const batch = (over) => ({
  total: 12,
  looked: 10,
  next: null,
  copied: 0,
  alreadyThere: 0,
  notFound: [],
  notCopied: [],
  ...over,
});

function open() {
  const onRecovered = vi.fn();
  render(<RecoverPictures onRecovered={onRecovered} />);
  fireEvent.click(screen.getByRole('button', { name: 'Bring back old pictures' }));
  return onRecovered;
}
const start = () => fireEvent.click(screen.getByRole('button', { name: 'Start' }));

beforeEach(() => postJSON.mockReset());

it('says a copy is public before anything is sent', () => {
  open();
  expect(screen.getByRole('dialog')).toHaveTextContent('anyone with its address can open it');
  expect(postJSON).not.toHaveBeenCalled();
});

it('asks for one batch after another, adds them up and names the pictures not found', async () => {
  postJSON
    .mockResolvedValueOnce(batch({ next: 'covers/k', copied: 9, notFound: ['A lost cover'] }))
    .mockResolvedValueOnce(batch({ looked: 12, copied: 1, alreadyThere: 1 }));
  const onRecovered = open();
  start();

  await waitFor(() => expect(onRecovered).toHaveBeenCalledTimes(1));
  expect(postJSON.mock.calls).toEqual([
    ['cms/images/recover', { after: '' }],
    ['cms/images/recover', { after: 'covers/k' }],
  ]);
  expect(screen.getByRole('status')).toHaveTextContent(
    '10 brought back, 1 already there, 1 not found.'
  );
  expect(screen.getByText('A lost cover')).toBeInTheDocument();
});

it('keeps what was done when a later batch fails, and says how to carry on', async () => {
  postJSON
    .mockResolvedValueOnce(batch({ next: 'covers/k', copied: 9 }))
    .mockRejectedValueOnce(new Error('The network dropped.'));
  open();
  start();
  expect(await screen.findByRole('alert')).toHaveTextContent('The network dropped. Press Start');
  expect(screen.getByRole('status')).toHaveTextContent('9 brought back');

  postJSON.mockResolvedValueOnce(batch({ looked: 12, copied: 2 }));
  start();
  await waitFor(() =>
    expect(postJSON).toHaveBeenLastCalledWith('cms/images/recover', { after: 'covers/k' })
  );
});

it('says so when the live server does not have the route yet', async () => {
  postJSON.mockRejectedValueOnce(Object.assign(new Error('failed with HTTP 404'), { status: 404 }));
  open();
  start();
  expect(await screen.findByRole('alert')).toHaveTextContent('server update that is not live yet');
});
