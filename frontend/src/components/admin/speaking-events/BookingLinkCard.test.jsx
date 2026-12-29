/** Speaking → Settings, "Booking link": read, saved, refused and removed. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import BookingLinkCard from './BookingLinkCard';

const getJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const LINK = 'https://booking.example/me';
const box = () => screen.findByLabelText('Your booking page');
const type = async (value) => fireEvent.change(await box(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save link' }));

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue({ settings: {} });
  sendJSON
    .mockReset()
    .mockImplementation(async (_path, _method, body) => ({ settings: { ...body } }));
  toast.mockReset();
});

describe('BookingLinkCard', () => {
  it('saves a link by itself, and then offers to open it', async () => {
    render(<BookingLinkCard />);
    await type(`  ${LINK}  `);
    expect(screen.queryByRole('link', { name: /Open the saved page/ })).toBeNull();
    save();
    expect(await screen.findByRole('link', { name: /Open the saved page/ })).toHaveAttribute(
      'href',
      LINK
    );
    expect(sendJSON).toHaveBeenCalledWith('cms/settings', 'PUT', { bookingUrl: LINK });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Booking link saved' }));
  });

  it('refuses what is not an https link, and sends nothing', async () => {
    render(<BookingLinkCard />);
    await type('booking.example/me');
    save();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Paste the whole link, starting with https://'
    );
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('takes the link off when the box is emptied', async () => {
    getJSON.mockResolvedValue({ settings: { bookingUrl: LINK } });
    render(<BookingLinkCard />);
    expect(await box()).toHaveValue(LINK);
    await type('');
    save();
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/settings', 'PUT', { bookingUrl: null })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Booking link removed' }))
    );
  });

  it('keeps the form closed when the saved link could not be read, until it can be', async () => {
    getJSON.mockRejectedValueOnce(new Error('offline'));
    getJSON.mockResolvedValue({ settings: { bookingUrl: LINK } });
    render(<BookingLinkCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await box()).toHaveValue(LINK);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says why a save failed and keeps what was typed', async () => {
    sendJSON.mockRejectedValue(new Error('Unknown field(s): bookingUrl'));
    render(<BookingLinkCard />);
    await type(LINK);
    save();
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Save failed',
          description: 'Unknown field(s): bookingUrl',
        })
      )
    );
    expect(await box()).toHaveValue(LINK);
  });
});
