/**
 * The Setup tab against a pretend server: what each card says and presses in
 * each state, the paste box with immediate activation on and off, the
 * switches, and a server that is older than the page.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { hardAssign } from '@/lib/hardNavigate';
import { takeReturn } from '@/lib/signInReturn';
import IntegrationsSetup from './IntegrationsSetup';

const toast = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
vi.mock('@/lib/hardNavigate', () => ({ hardAssign: vi.fn(), hardReplace: vi.fn() }));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const APP = '00000000-0000-0000-0000-000000000001';
const AT = '2026-12-01T10:00:00.000Z';
const notFound = () => Promise.reject(Object.assign(new Error('Not found'), { status: 404 }));

const secret = (name, label, state = 'live', checkedWith = []) => ({
  secret: name,
  label,
  help: 'A made-up line.',
  state,
  activation: { available: true, checkedWith },
});
const PODBEAN = ['PODBEAN-CLIENT-ID', 'PODBEAN-CLIENT-SECRET'];

/** Every route's answer; a test changes the ones it is about. */
function server() {
  return {
    'cms/outlook-calendar': {
      connection: {
        status: 'connected',
        clientId: APP,
        account: 'you@example.com',
        last: { at: AT, count: 1 },
        waiting: null,
      },
    },
    'cms/work-bookings': {
      bookings: {
        status: 'off',
        clientId: APP,
        mailbox: 'you@example.org',
        names: ['Intro call'],
        account: '',
      },
    },
    'cms/secrets': {
      activation: { enabled: true },
      secrets: [
        secret('RESEND-API-KEY', 'Resend'),
        secret('TELEGRAM-BOT-TOKEN', 'Telegram — bot token'),
        secret('TELEGRAM-CHAT-ID', 'Telegram — chat id'),
        secret('LINKIE-API-KEY', 'Linkie', 'never'),
        secret(PODBEAN[0], 'Podbean — client ID', 'live', ['the client secret']),
        secret(PODBEAN[1], 'Podbean — client secret', 'live', ['the client ID']),
      ],
    },
    'cms/credentials': { credentials: [] },
    'cms/config/mcp-servers': {
      items: [
        { id: 'replicate-mcp', enabled: true, hasOauthToken: true, oauth: { status: 'connected' } },
        { id: 'hostinger-mcp', enabled: false, oauth: { status: 'disconnected' } },
      ],
    },
    'cms/setup/telegram': { telegram: { status: 'off', failedAt: null } },
    'cms/setup/switches': {
      held: false,
      switches: [
        {
          id: 'COLLECT_BEE_NOTES',
          name: 'Collect Bee voice notes',
          about: 'New notes.',
          every: 'Every 30 minutes',
          on: false,
        },
      ],
    },
  };
}

let answers;
const tests = {
  results: {},
  persisted: {},
  testing: new Set(),
  ensurePersisted: vi.fn(),
  runTest: vi.fn(),
};

async function show(state = null) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/admin/integrations', state }]}>
      <IntegrationsSetup tests={tests} />
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.queryByText('Checking your connections')).toBeNull());
}

const card = (name) => screen.getByRole('region', { name });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  answers = server();
  getJSON.mockImplementation((route) => {
    const answer = answers[route];
    return typeof answer === 'function' ? answer() : Promise.resolve(answer);
  });
  postJSON.mockResolvedValue({});
  sendJSON.mockResolvedValue({});
});
afterEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe('the cards', () => {
  it('say where each connection stands', async () => {
    await show();
    expect(screen.getByRole('heading', { name: '3 of 6 are connected' })).toBeTruthy();
    expect(card('Personal calendar').textContent).toContain('1 date is on it.');
    expect(card('Newsletter').textContent).toContain('the key works');
    expect(card('Hostinger').textContent).toContain('This sign-in ran out');
    expect(screen.getByRole('button', { name: 'Connect again, Hostinger' })).toBeTruthy();
    // The newsletter works with a key, so there is no sign-in to forget.
    expect(screen.queryByRole('button', { name: 'Disconnect Newsletter' })).toBeNull();
  });

  it('leave for Microsoft, and remember to come back here', async () => {
    postJSON.mockResolvedValue({ address: 'https://login.example.test/authorize' });
    await show();
    press('Connect, Business calendar');
    await waitFor(() =>
      expect(hardAssign).toHaveBeenCalledWith('https://login.example.test/authorize')
    );
    expect(postJSON).toHaveBeenCalledWith('cms/work-bookings/connect', {});
    expect(takeReturn()).toBe('/admin/integrations?tab=setup');
  });

  it('show why a sign-in came back without a connection', async () => {
    await show({ business: { problem: 'You turned the sign-in down at Microsoft.' } });
    expect(within(card('Business calendar')).getByRole('alert').textContent).toContain(
      'turned the sign-in down'
    );
  });

  it('point to the Calendar while an account has never been named', async () => {
    answers['cms/work-bookings'].bookings.clientId = '';
    answers['cms/outlook-calendar'].connection = { status: 'off', clientId: '', waiting: null };
    await show();
    for (const name of ['Set it up, Business calendar', 'Set it up, Personal calendar']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(
        '/admin/calendar?tab=outside'
      );
    }
  });

  it('open the code for the personal calendar', async () => {
    const { connection } = answers['cms/outlook-calendar'];
    Object.assign(connection, { status: 'signed-out', account: '' });
    postJSON.mockResolvedValue({
      connection: {
        ...connection,
        waiting: { code: 'MADEUP12', address: 'https://microsoft.example.test/device' },
      },
    });
    await show();
    press('Connect again, Personal calendar');
    const box = await screen.findByRole('dialog');
    expect(box.textContent).toContain('MADEUP12');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(await screen.findByRole('button', { name: 'Show the code, Personal calendar' }));
    expect(card('Personal calendar').textContent).toContain('Connecting');
  });

  it('connect the Telegram bot, and say when its message did not go out', async () => {
    postJSON.mockResolvedValueOnce({
      telegram: { status: 'connected', failedAt: null, told: false },
    });
    await show();
    press('Connect, Messages to you');
    expect((await within(card('Messages to you')).findByRole('alert')).textContent).toContain(
      'Check the chat id'
    );
    postJSON.mockResolvedValueOnce({
      telegram: { status: 'connected', failedAt: null, told: true },
    });
    press('Send a test, Messages to you');
    expect(await screen.findByText('Telegram has a message for you.')).toBeTruthy();
  });

  it('ask before disconnecting', async () => {
    postJSON.mockResolvedValue({ connection: { status: 'off', clientId: APP }, cleared: true });
    await show();
    press('Disconnect Personal calendar');
    expect(postJSON).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/outlook-calendar/disconnect', {})
    );
  });

  it('say what each may do', async () => {
    await show();
    press('What it can do, Business calendar');
    expect(card('Business calendar').textContent).toContain('It can’t change anything');
    press('Hide what it can do, Business calendar');
    expect(card('Business calendar').textContent).not.toContain('It can’t change anything');
  });

  it('keep the rest when one cannot be read, and try it again', async () => {
    answers['cms/config/mcp-servers'] = () => Promise.reject(new Error('The list is resting.'));
    await show();
    expect(card('Replicate').textContent).toContain('The list is resting.');
    expect(card('Personal calendar').textContent).toContain('Connected as');
    answers['cms/config/mcp-servers'] = server()['cms/config/mcp-servers'];
    press('Try again, Replicate');
    await waitFor(() =>
      expect(card('Replicate').textContent).toContain('The assistant can use it.')
    );
  });
});

describe('the keys', () => {
  it('save a key, check it and use it', async () => {
    sendJSON.mockResolvedValue({ activated: true, message: 'Accepted.' });
    await show();
    press('Add the Linkie key');
    const box = screen.getByRole('dialog');
    fireEvent.change(within(box).getByLabelText('Key'), { target: { value: ' made-up ' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Save and check' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sendJSON.mock.calls).toEqual([
      ['cms/secrets', 'PUT', { secret: 'LINKIE-API-KEY', value: 'made-up' }],
      ['cms/secrets/activation', 'POST', { secret: 'LINKIE-API-KEY' }],
    ]);
  });

  it('save both halves of a pair before either is checked', async () => {
    sendJSON.mockResolvedValue({ activated: true });
    await show();
    press('Replace the Podbean key');
    const box = screen.getByRole('dialog');
    fireEvent.change(within(box).getByLabelText('client ID'), { target: { value: 'one' } });
    fireEvent.change(within(box).getByLabelText('client secret'), { target: { value: 'two' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Save and check' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(3));
    expect(sendJSON.mock.calls.map(([route]) => route)).toEqual([
      'cms/secrets',
      'cms/secrets',
      'cms/secrets/activation',
    ]);
  });

  it('never say that a waiting key works', async () => {
    answers['cms/secrets'].activation.enabled = false;
    await show();
    press('Add the Linkie key');
    const box = screen.getByRole('dialog');
    expect(box.textContent).toContain('when its server restarts');
    fireEvent.change(within(box).getByLabelText('Key'), { target: { value: 'made-up' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sendJSON).toHaveBeenCalledTimes(1);
  });

  it('keep the box and what was pasted when the server refuses it', async () => {
    sendJSON.mockRejectedValue(new Error('That is too short to be a key.'));
    await show();
    press('Add the Linkie key');
    const box = screen.getByRole('dialog');
    fireEvent.change(within(box).getByLabelText('Key'), { target: { value: 'x' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Save and check' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'That is too short to be a key.' })
      )
    );
    expect(within(box).getByLabelText('Key').value).toBe('x');
  });
});

describe('the switches', () => {
  const bee = () => screen.getByRole('switch', { name: 'Collect Bee voice notes' });

  it('turn a timer on, and show what the server says', async () => {
    const on = structuredClone(answers['cms/setup/switches']);
    on.switches[0].on = true;
    sendJSON.mockResolvedValue(on);
    await show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Collect Bee voice notes' }));
    await waitFor(() => expect(bee().getAttribute('aria-checked')).toBe('true'));
    expect(sendJSON).toHaveBeenCalledWith('cms/setup/switches', 'PUT', {
      id: 'COLLECT_BEE_NOTES',
      on: true,
    });
  });

  it('stay as they were when the server refuses', async () => {
    sendJSON.mockRejectedValue(new Error('Try again in a moment.'));
    await show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Collect Bee voice notes' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The switch was not changed' })
      )
    );
    expect(bee().getAttribute('aria-checked')).toBe('false');
  });

  it('say when every timer is held', async () => {
    answers['cms/setup/switches'].held = true;
    await show();
    expect(await screen.findByText(/All of the site’s timers are held/)).toBeTruthy();
  });
});

describe('a server older than the page', () => {
  it('says what waits, and keeps everything else working', async () => {
    answers['cms/setup/telegram'] = notFound;
    answers['cms/setup/switches'] = notFound;
    delete answers['cms/secrets'].activation;
    await show();
    expect(card('Messages to you').textContent).toContain(
      'This starts after the next server deploy.'
    );
    expect(
      await screen.findByText('The timers’ switches start after the next server deploy')
    ).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toEqual([]);
    expect(card('Personal calendar').textContent).toContain('Connected as you@example.com.');
    expect(screen.getByRole('button', { name: 'Add the Linkie key' })).toBeTruthy();
  });
});
