/** The business account and its bookings: the settings, the sign-in, the check and the switch. */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { hardAssign } from '@/lib/hardNavigate';
import { runAxe } from '@/test-utils/axe';
import BookedMeetings, { foundWords } from './BookedMeetings';
import BusinessAccount, { APP_COMMAND, RETURN_ADDRESS, signInCommand } from './BusinessAccount';
import useBusiness from './useBusiness';
import { REDIRECT_URI } from '../../../../../../functions/src/lib/work-bookings/return-address.js';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
vi.mock('@/lib/hardNavigate', () => ({ hardAssign: vi.fn() }));

const APP_ID = '00000000-0000-0000-0000-000000000001';
const NAMES = ['30 minutes meeting', '15 minutes meeting'];
const OFF = {
  enabled: false,
  mailbox: '',
  names: NAMES,
  clientId: '',
  status: 'off',
  account: '',
  connectedAt: null,
};
const READY = { ...OFF, mailbox: 'owner@example.com', clientId: APP_ID };
const CONNECTED = {
  ...READY,
  enabled: true,
  status: 'connected',
  account: 'owner@example.com',
  connectedAt: '2027-01-04T15:00:00.000Z',
};

function Parts() {
  const business = useBusiness();
  return (
    <>
      <BusinessAccount business={business} />
      <BookedMeetings business={business} />
    </>
  );
}
const show = (state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/admin/calendar', state }]}>
      <Parts />
    </MemoryRouter>
  );
const open = async (bookings, state) => {
  getJSON.mockResolvedValue({ ok: true, bookings });
  sendJSON.mockImplementation(async (_route, _method, body) => ({
    bookings: { ...bookings, ...body },
  }));
  const view = show(state);
  await screen.findByLabelText('Your meeting types');
  return view;
};
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const part = (name) => within(screen.getByRole('region', { name }));

afterEach(() => vi.resetAllMocks());

describe('The business account', () => {
  it('needs an address and an application id, saved, before it can connect', async () => {
    const { container } = await open(OFF);
    const connect = () => screen.getByRole('button', { name: 'Connect business account' });
    expect(connect()).toBeDisabled();
    type('Business email address', ' owner@example.com ');
    type('Application id', APP_ID);
    // Typed is not saved.
    expect(connect()).toBeDisabled();
    fireEvent.click(part('Business account').getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(connect()).toBeEnabled());
    expect(sendJSON).toHaveBeenCalledWith('cms/work-bookings', 'PUT', {
      mailbox: 'owner@example.com',
      clientId: APP_ID,
    });
    expect((await runAxe(container)).violations).toEqual([]);
  });

  it('gives the lines that make the app, for the directory of the address', async () => {
    await open(OFF);
    expect(screen.getByText(signInCommand(''))).toHaveTextContent('--tenant example.com ');
    type('Business email address', 'owner@example.org');
    expect(screen.getByText(signInCommand('owner@example.org'))).toHaveTextContent(
      '--tenant example.org '
    );
    expect(screen.getByText(APP_COMMAND)).toBeInTheDocument();
    expect(RETURN_ADDRESS).toBe(REDIRECT_URI);
  });

  it('leaves for Microsoft in this tab', async () => {
    await open(READY);
    postJSON.mockResolvedValue({ ok: true, address: 'https://login.microsoftonline.com/x' });
    press('Connect business account');
    await waitFor(() =>
      expect(hardAssign).toHaveBeenCalledWith('https://login.microsoftonline.com/x')
    );
    expect(postJSON).toHaveBeenCalledWith('cms/work-bookings/connect', {});
  });

  it('says why a sign-in did not work, whether it stopped here or on the way back', async () => {
    await open(READY, { business: { problem: 'You turned the sign-in down.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('You turned the sign-in down.');
    postJSON.mockRejectedValue(new Error('Save the address first.'));
    press('Connect business account');
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Save the address first.')
    );
    expect(hardAssign).not.toHaveBeenCalled();
  });

  it('says who is connected, and asks before it disconnects', async () => {
    const { container } = await open(CONNECTED);
    expect(screen.getByText('Connected as owner@example.com.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Application id')).not.toBeInTheDocument();
    expect((await runAxe(container)).violations).toEqual([]);
    postJSON.mockResolvedValue({ ok: true, bookings: READY });
    press('Disconnect');
    expect(postJSON).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(
      await screen.findByRole('button', { name: 'Connect business account' })
    ).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledWith('cms/work-bookings/disconnect', {});
    expect(screen.getByRole('switch', { name: 'Bookings' })).not.toBeChecked();
  });

  it('warns when Microsoft signed it out', async () => {
    await open({ ...CONNECTED, status: 'signed-out' });
    expect(screen.getByRole('alert')).toHaveTextContent('Microsoft signed this account out');
    expect(screen.getByRole('button', { name: 'Connect business account' })).toBeEnabled();
  });

  it.each([
    [
      'has no such route',
      () => getJSON.mockRejectedValue(Object.assign(new Error(), { status: 404 })),
    ],
    [
      'answers without how the sign-in stands',
      () =>
        getJSON.mockResolvedValue({
          bookings: { enabled: false, mailbox: 'owner@example.com', names: NAMES },
        }),
    ],
  ])('says what it waits for while the server is older and %s', async (_case, answers) => {
    answers();
    show();
    expect(await screen.findByText('This starts after the next server deploy')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Bookings' })).not.toBeInTheDocument();
  });

  it('offers another try when a read fails', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('The database is away'), { status: 503 }));
    show();
    expect(await screen.findByText('The database is away')).toBeInTheDocument();
    getJSON.mockResolvedValue({ bookings: READY });
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByLabelText('Your meeting types')).toBeInTheDocument();
  });
});

describe('Bookings', () => {
  it('cannot be switched on or checked while no account is connected', async () => {
    await open(READY);
    expect(screen.getByRole('switch', { name: 'Bookings' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled();
  });

  it('sends one name for each line, and shows what was saved', async () => {
    await open(CONNECTED);
    sendJSON.mockResolvedValue({ bookings: { ...CONNECTED, names: ['Coffee chat'] } });
    type('Your meeting types', 'coffee chat\n\n  Coffee chat ');
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled();
    press('Save');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(sendJSON.mock.calls[0][2]).toEqual({ names: ['coffee chat', 'Coffee chat'] });
    expect(screen.getByLabelText('Your meeting types')).toHaveValue('Coffee chat');
    expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
  });

  it('says what a check found, and why one stopped', async () => {
    await open(CONNECTED);
    postJSON.mockResolvedValueOnce({ ok: true, days: 60, meetings: 9, booked: 2 });
    press('Check now');
    expect(await screen.findByText(/it has 2 bookings\.$/)).toBeInTheDocument();
    postJSON.mockRejectedValueOnce(new Error('This account has no calendar.'));
    press('Check now');
    expect(await screen.findByRole('alert')).toHaveTextContent('This account has no calendar.');
    expect(screen.queryByText(/it has 2 bookings/)).not.toBeInTheDocument();
  });

  it('switches off and on', async () => {
    await open(CONNECTED);
    fireEvent.click(screen.getByRole('switch', { name: 'Bookings' }));
    expect(await screen.findByText('Switched off.')).toBeInTheDocument();
    expect(sendJSON).toHaveBeenCalledWith('cms/work-bookings', 'PUT', { enabled: false });
    fireEvent.click(screen.getByRole('switch', { name: 'Bookings' }));
    expect(await screen.findByText('Your bookings show on the Calendar.')).toBeInTheDocument();
  });

  it.each([
    [{ days: 60, meetings: 0, booked: 0 }, /it has no meetings\.$/],
    [{ days: 60, meetings: 1, booked: 0 }, /it has 1 meeting, and none has one of these names\.$/],
    [{ days: 60, meetings: 3, booked: 1 }, /it has 1 booking\.$/],
  ])('puts %j in words', (found, words) => {
    expect(foundWords(found)).toMatch(words);
  });
});
