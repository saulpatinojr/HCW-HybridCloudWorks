/**
 * The Email intake senders card (#2163): it starts empty, adds a sender
 * through the API, and switches one off or removes it. Placeholder data only.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const toast = vi.fn();
const getJSON = vi.fn();
const sendJSON = vi.fn();

vi.mock('@/lib/api', () => ({
  getJSON: (...a) => getJSON(...a),
  sendJSON: (...a) => sendJSON(...a),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));

import IntakeSendersCard, { NOT_AVAILABLE_YET } from './IntakeSendersCard';

const SENDER = {
  id: 'id-1',
  kind: 'email',
  value: 'organizer@example.net',
  note: '',
  enabled: true,
};

beforeEach(() => {
  toast.mockReset();
  getJSON.mockReset();
  sendJSON.mockReset();
});

describe('IntakeSendersCard', () => {
  it('says the list is empty, then adds a sender', async () => {
    getJSON.mockResolvedValue({ ok: true, senders: [] });
    sendJSON.mockResolvedValue({ ok: true, added: true, sender: SENDER });
    render(<IntakeSendersCard />);
    await screen.findByText(/No senders yet/);

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'organizer@example.net' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add sender/ }));

    await screen.findByText('organizer@example.net');
    expect(sendJSON).toHaveBeenCalledWith('cms/speaking-intake/senders', 'POST', {
      kind: 'email',
      value: 'organizer@example.net',
    });
  });

  it('switches a sender off and removes it', async () => {
    getJSON.mockResolvedValue({ ok: true, senders: [SENDER] });
    render(<IntakeSendersCard />);
    await screen.findByText('organizer@example.net');

    sendJSON.mockResolvedValueOnce({ ok: true, sender: { ...SENDER, enabled: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await screen.findByText(/switched off/);
    expect(sendJSON).toHaveBeenLastCalledWith('cms/speaking-intake/senders/id-1', 'PATCH', {
      enabled: false,
    });

    sendJSON.mockResolvedValueOnce({ ok: true, id: 'id-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove organizer@example.net' }));
    await waitFor(() => expect(screen.queryByText('organizer@example.net')).toBeNull());
    await screen.findByText(/No senders yet/);
  });

  it('turns receipts on, and leaves the switch out for an older server', async () => {
    getJSON.mockResolvedValue({ ok: true, senders: [SENDER], sendReceipts: false });
    const { unmount } = render(<IntakeSendersCard />);
    const box = await screen.findByRole('checkbox', { name: /Send a receipt by email/ });
    expect(box.checked).toBe(false);

    sendJSON.mockResolvedValueOnce({ ok: true, sendReceipts: true });
    fireEvent.click(box);
    await waitFor(() => expect(box.checked).toBe(true));
    expect(sendJSON).toHaveBeenLastCalledWith('cms/speaking-intake/settings', 'PATCH', {
      sendReceipts: true,
    });
    unmount();

    getJSON.mockResolvedValue({ ok: true, senders: [SENDER] });
    render(<IntakeSendersCard />);
    await screen.findByText('organizer@example.net');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('says the server is not updated yet when the live server has no sender routes', async () => {
    const missing = Object.assign(new Error('cms/speaking-intake/senders failed with HTTP 404.'), {
      status: 404,
    });
    getJSON.mockRejectedValue(missing);
    render(<IntakeSendersCard />);
    expect(await screen.findByTestId('intake-senders-not-yet')).toHaveTextContent(
      NOT_AVAILABLE_YET
    );
    // No form that could only fail, no alert, no receipt switch.
    expect(screen.queryByRole('button', { name: /Add sender/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows any other read failure with a way to try again', async () => {
    getJSON.mockRejectedValueOnce(Object.assign(new Error('Server busy'), { status: 503 }));
    getJSON.mockResolvedValueOnce({ ok: true, senders: [] });
    render(<IntakeSendersCard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server busy');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/No senders yet/);
  });
});
