/** Bookings: the settings, the check and the switch. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { runAxe } from '@/test-utils/axe';
import BookedMeetings, { foundWords } from './BookedMeetings';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const NAMES = ['30 minutes meeting', '15 minutes meeting'];
const SAVED = { enabled: false, mailbox: 'owner@example.com', names: NAMES };
const open = async (bookings) => {
  getJSON.mockResolvedValue({ ok: true, bookings });
  sendJSON.mockImplementation(async (_route, _method, body) => ({
    bookings: { ...bookings, ...body },
  }));
  const view = render(<BookedMeetings />);
  await screen.findByLabelText('Your meeting types');
  return view;
};
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => vi.resetAllMocks());

describe('Bookings', () => {
  it('cannot be switched on or checked before an address is saved', async () => {
    const { container } = await open({ ...SAVED, mailbox: '' });
    expect(screen.getByRole('switch', { name: 'Bookings' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('The calendar’s email address'), {
      target: { value: ' owner@example.com ' },
    });
    // Typed is not saved.
    expect(screen.getByRole('switch', { name: 'Bookings' })).toBeDisabled();
    press('Save');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(sendJSON).toHaveBeenCalledWith('cms/work-bookings', 'PUT', {
      mailbox: 'owner@example.com',
      names: NAMES,
    });
    expect(screen.getByRole('switch', { name: 'Bookings' })).toBeEnabled();
    expect((await runAxe(container)).violations).toEqual([]);
  });

  it('sends one name for each line', async () => {
    await open(SAVED);
    fireEvent.change(screen.getByLabelText('Your meeting types'), {
      target: { value: 'Coffee chat\n\n  Design review ' },
    });
    press('Save');
    await waitFor(() =>
      expect(sendJSON.mock.calls[0][2].names).toEqual(['Coffee chat', 'Design review'])
    );
  });

  it('shows what was saved, so a name typed twice does not look unsaved', async () => {
    await open(SAVED);
    sendJSON.mockResolvedValue({ bookings: { ...SAVED, names: ['Coffee chat'] } });
    fireEvent.change(screen.getByLabelText('Your meeting types'), {
      target: { value: 'coffee chat\nCoffee chat' },
    });
    press('Save');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your meeting types')).toHaveValue('Coffee chat');
    expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
  });

  it('says what a check found, and why one stopped', async () => {
    await open(SAVED);
    postJSON.mockResolvedValueOnce({ ok: true, days: 60, meetings: 9, booked: 2 });
    press('Check now');
    expect(await screen.findByRole('status')).toHaveTextContent('it has 2 bookings.');
    postJSON.mockRejectedValueOnce(new Error('Microsoft has no calendar at that address.'));
    press('Check now');
    expect(await screen.findByRole('alert')).toHaveTextContent('no calendar at that address');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('switches on', async () => {
    await open(SAVED);
    fireEvent.click(screen.getByRole('switch', { name: 'Bookings' }));
    expect(await screen.findByText('Your bookings show on the Calendar.')).toBeInTheDocument();
    expect(sendJSON).toHaveBeenCalledWith('cms/work-bookings', 'PUT', { enabled: true });
    expect(screen.getByRole('switch', { name: 'Bookings' })).toBeChecked();
  });

  it('says what it waits for while the server is older, and offers another try when a read fails', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    const { unmount } = render(<BookedMeetings />);
    expect(await screen.findByText(/after the next server deploy/)).toBeInTheDocument();
    unmount();
    getJSON.mockRejectedValue(Object.assign(new Error('The database is away'), { status: 503 }));
    render(<BookedMeetings />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The database is away');
    getJSON.mockResolvedValue({ bookings: SAVED });
    press('Try again');
    expect(await screen.findByLabelText('Your meeting types')).toBeInTheDocument();
  });

  it.each([
    [{ days: 60, meetings: 0, booked: 0 }, /it has no meetings\.$/],
    [{ days: 60, meetings: 1, booked: 0 }, /it has 1 meeting, and none has one of these names\.$/],
    [{ days: 60, meetings: 3, booked: 1 }, /it has 1 booking\.$/],
  ])('puts %j in words', (found, words) => {
    expect(foundWords(found)).toMatch(words);
  });
});
