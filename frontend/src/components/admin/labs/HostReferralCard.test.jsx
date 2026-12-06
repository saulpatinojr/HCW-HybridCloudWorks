/**
 * The host referral link on Admin → Labs → Settings (owner decision
 * 2026-12-05): loaded and saved through the platform-settings route, saved
 * under the version it read, refusing what the server would refuse, and
 * calm against a server that does not have the setting yet (404).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));

import HostReferralCard, { NOT_AVAILABLE_YET, isSavableReferralUrl } from './HostReferralCard';
import SettingsTab from './SettingsTab';

const ROUTE = 'cms/platform-settings/labs-public';
const LINK = 'https://example.com/referral?code=SAMPLE1';

const field = () => screen.findByLabelText('Referral link');
const save = () => fireEvent.click(screen.getByRole('button', { name: /save/i }));

beforeEach(() => {
  getJSON.mockReset();
  sendJSON.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('HostReferralCard', () => {
  it('loads the stored link from the labs-public setting', async () => {
    getJSON.mockResolvedValue({
      value: { hostReferralUrl: LINK },
      exists: true,
      stored: 'valid',
      etag: '"v1"',
    });
    render(<HostReferralCard />);
    expect(await field()).toHaveValue(LINK);
    expect(getJSON).toHaveBeenCalledWith(ROUTE);
    expect(screen.getByRole('heading', { name: /host referral link/i })).toBeInTheDocument();
  });

  it('saves the trimmed link under the version it read', async () => {
    getJSON.mockResolvedValue({ value: { hostReferralUrl: '' }, exists: true, etag: '"v1"' });
    sendJSON.mockResolvedValue({ value: { hostReferralUrl: LINK }, etag: '"v2"' });
    render(<HostReferralCard />);
    fireEvent.change(await field(), { target: { value: `  ${LINK} ` } });
    save();
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON).toHaveBeenCalledWith(
      ROUTE,
      'PUT',
      { hostReferralUrl: LINK },
      { headers: { 'If-Match': '"v1"' } }
    );
  });

  it('saves an empty value, which hides the line', async () => {
    getJSON.mockResolvedValue({ value: { hostReferralUrl: LINK }, exists: true, etag: '"v1"' });
    sendJSON.mockResolvedValue({ value: { hostReferralUrl: '' }, etag: '"v2"' });
    render(<HostReferralCard />);
    fireEvent.change(await field(), { target: { value: '' } });
    save();
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON.mock.calls[0][2]).toEqual({ hostReferralUrl: '' });
  });

  it('will not save a link that is not https, and says why', async () => {
    getJSON.mockResolvedValue({ value: { hostReferralUrl: '' }, exists: false });
    render(<HostReferralCard />);
    fireEvent.change(await field(), { target: { value: 'http://example.com/r' } });
    expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
    expect(screen.getByText(/not a link the site can show/i)).toBeInTheDocument();
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('will not save a link with a user name in it', async () => {
    getJSON.mockResolvedValue({ value: { hostReferralUrl: '' }, exists: false });
    render(<HostReferralCard />);
    fireEvent.change(await field(), { target: { value: 'https://user@example.com/r' } });
    expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('says the setting is not available yet against a server without it (404), with no error or form', async () => {
    getJSON.mockRejectedValue(
      Object.assign(new Error('Unknown platform setting'), { status: 404 })
    );
    render(<HostReferralCard />);
    expect(await screen.findByTestId('host-referral-not-yet')).toHaveTextContent(NOT_AVAILABLE_YET);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByLabelText('Referral link')).toBeNull();
  });

  it('shows a failed read as an error with a retry, and no form', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Server unavailable'), { status: 503 }));
    render(<HostReferralCard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable');
    expect(screen.queryByLabelText('Referral link')).toBeNull();
  });

  it('is on the Labs Settings tab, above the provisioning steps', async () => {
    getJSON.mockResolvedValue({ value: { hostReferralUrl: '' }, exists: false });
    render(<SettingsTab />);
    await field();
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings.findIndex((t) => /host referral link/i.test(t))).toBeLessThan(
      headings.findIndex((t) => /provisioning steps/i.test(t))
    );
  });
});

describe('isSavableReferralUrl', () => {
  it.each([
    ['', true],
    ['  ', true],
    [LINK, true],
    ['http://example.com', false],
    ['example.com/r', false],
    ['https://example.com/a b', false],
    ['https://example.com/"x', false],
    ['https://:443/x', false],
    ['https://[bad/x', false],
  ])('%j → %s', (value, expected) => {
    expect(isSavableReferralUrl(value)).toBe(expected);
  });
});
