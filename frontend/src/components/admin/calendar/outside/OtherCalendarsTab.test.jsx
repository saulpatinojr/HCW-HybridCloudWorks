/** Your other calendars: what goes out, connecting Outlook, and the optional invitation. */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { runAxe } from '@/test-utils/axe';
import { ASK_EVERY_MS } from './ConnectOutlook';
import OtherCalendarsTab from './OtherCalendarsTab';
import OutsideLine from './OutsideLine';
import useOutlook, { OutsideContext } from './useOutlook';

// They read settings of their own (BusinessAccount.test.jsx).
vi.mock('./BookedMeetings', () => ({ default: () => null }));
vi.mock('./BusinessAccount', () => ({ default: () => null }));
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const APP_ID = '00000000-0000-0000-0000-000000000001';
const connection = (rest = {}) => ({
  status: 'off',
  clientId: '',
  send: { talks: true, holds: true, exams: true, endings: true, calls: true, events: true },
  invite: { enabled: false, address: '' },
  account: '',
  connectedAt: null,
  last: null,
  waiting: null,
  ...rest,
});
const CONNECTED = connection({
  status: 'connected',
  clientId: APP_ID,
  account: 'owner@example.com',
  last: { at: '2027-01-04T15:00:00.000Z', count: 12, error: '' },
});
const WAITING = {
  code: 'ABCD-1234',
  address: 'https://microsoft.com/devicelogin',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

function Page() {
  return <OtherCalendarsTab outlook={useOutlook(true)} />;
}
const open = async (stands) => {
  getJSON.mockResolvedValue({ ok: true, connection: stands });
  render(<Page />);
  await screen.findByText('What goes out');
};

beforeEach(() => {
  sendJSON.mockImplementation(async (_route, _method, settings) => ({
    connection: { ...CONNECTED, ...settings, send: { ...CONNECTED.send, ...settings.send } },
  }));
  postJSON.mockResolvedValue({ connection: CONNECTED });
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('Your other calendars', () => {
  it('says what it waits for while the server is older than the page', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }));
    render(<Page />);
    expect(await screen.findByText('This starts after the next server deploy')).toBeInTheDocument();
  });

  it('shows the problem and asks again when the connection cannot be read', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('The database is away'), { status: 503 }));
    render(<Page />);
    expect(await screen.findByText('The database is away')).toBeInTheDocument();
  });

  it('needs the application id before it can connect', async () => {
    await open(connection());
    expect(screen.getByRole('button', { name: 'Connect personal account' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Application id'), { target: { value: ` ${APP_ID} ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/outlook-calendar', 'PUT', { clientId: APP_ID })
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('shows the code, waits for the sign-in and moves on by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ready = connection({ clientId: APP_ID });
    postJSON
      .mockResolvedValueOnce({ connection: { ...ready, waiting: WAITING } })
      .mockResolvedValueOnce({ connection: { ...ready, waiting: WAITING }, state: 'waiting' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ connection: CONNECTED, state: 'connected' });
    await open(ready);
    fireEvent.click(screen.getByRole('button', { name: 'Connect personal account' }));
    expect(await screen.findByText('ABCD-1234')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Microsoft’s page' })).toHaveAttribute(
      'href',
      WAITING.address
    );
    for (let i = 0; i < 3; i += 1) {
      await act(() => vi.advanceTimersByTimeAsync(ASK_EVERY_MS));
    }
    expect(await screen.findByText('Connected as owner@example.com.')).toBeInTheDocument();
    expect(postJSON.mock.calls.map(([route]) => route)).toEqual([
      'cms/outlook-calendar/connect',
      'cms/outlook-calendar/collect',
      'cms/outlook-calendar/collect',
      'cms/outlook-calendar/collect',
    ]);
  });

  it('says why when the sign-in ended', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    postJSON.mockResolvedValue({
      connection: connection({ clientId: APP_ID }),
      state: 'ended',
      reason: 'Press Connect for a new code.',
    });
    await open(connection({ clientId: APP_ID, waiting: WAITING }));
    await act(() => vi.advanceTimersByTimeAsync(ASK_EVERY_MS));
    expect(await screen.findByRole('alert')).toHaveTextContent('Press Connect for a new code.');
    expect(screen.getByRole('button', { name: 'Connect personal account' })).toBeEnabled();
  });

  it('says how many dates are out, and warns when Outlook signed it out', async () => {
    await open(CONNECTED);
    expect(screen.getByText(/12 dates are on it\./)).toHaveTextContent(
      'Connected as owner@example.com. 12 dates are on it.'
    );
    getJSON.mockResolvedValue({ connection: { ...CONNECTED, status: 'signed-out' } });
    render(<Page />);
    expect(await screen.findByText(/Outlook is signed out/)).toBeInTheDocument();
  });

  it('sends a changed switch to Outlook at once', async () => {
    await open(CONNECTED);
    fireEvent.click(screen.getByRole('switch', { name: 'Exams' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('cms/outlook-calendar/sync', {}));
    expect(sendJSON).toHaveBeenCalledWith('cms/outlook-calendar', 'PUT', {
      send: { exams: false },
    });
  });

  it('keeps the work invitation off until there is an address', async () => {
    await open(CONNECTED);
    const invite = screen.getByRole('switch', { name: 'Invite my work address' });
    expect(invite).not.toBeChecked();
    expect(invite).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Work email address'), {
      target: { value: 'me@work.example' },
    });
    fireEvent.click(invite);
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/outlook-calendar', 'PUT', {
        invite: { enabled: true, address: 'me@work.example' },
      })
    );
  });

  it.each([
    ['before it is connected', connection()],
    ['with a code on screen', connection({ clientId: APP_ID, waiting: WAITING })],
    ['while it is connected', CONNECTED],
  ])('gives axe nothing to report %s', async (_name, stands) => {
    await open(stands);
    expect(await runAxe(document.body.firstChild)).toHaveNoViolations();
  });

  it('asks before it disconnects', async () => {
    postJSON.mockResolvedValue({ connection: connection({ clientId: APP_ID }), cleared: true });
    await open(CONNECTED);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(postJSON).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(
      await screen.findByRole('button', { name: 'Connect personal account' })
    ).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledWith('cms/outlook-calendar/disconnect', {});
  });
});

describe('OutsideLine', () => {
  const exam = { id: 'exam-1', kind: 'exam', title: 'AZ-305', meta: {} };
  const show = (item, stands) =>
    render(
      <OutsideContext.Provider value={stands}>
        <OutsideLine item={item} />
      </OutsideContext.Provider>
    );

  it('says how an item looks on the other calendars, once Outlook is connected', () => {
    show(exam, CONNECTED);
    expect(screen.getByText('Exam: AZ-305')).toBeInTheDocument();
  });

  it('says that an item is not sent', () => {
    show({ ...exam, kind: 'content' }, CONNECTED);
    expect(screen.getByText('Not sent')).toBeInTheDocument();
  });

  it('is absent while Outlook is not connected', () => {
    expect(show(exam, connection()).container).toBeEmptyDOMElement();
    expect(show(exam, null).container).toBeEmptyDOMElement();
  });
});
