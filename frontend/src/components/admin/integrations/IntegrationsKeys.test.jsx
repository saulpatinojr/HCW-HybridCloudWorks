/**
 * The Keys tab. The write tests moved from IntegrationsPage.test.jsx (#570).
 * What must hold: every key shows under its group with the services that use
 * it, a write is the same PUT to the same route, one write runs at a time, a
 * failed refresh leaves no stale lights, and no secret value ever renders.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

import IntegrationsKeys from './IntegrationsKeys';

const getJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  postJSON: vi.fn(),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const renderKeys = (props) =>
  render(
    <MemoryRouter>
      <IntegrationsKeys {...props} />
    </MemoryRouter>
  );

// The API's real shape. `section` is a GROUP id - the same vocabulary the
// page renders headings from.
const item = (overrides = {}) => ({
  secret: 'GEMINI-API-KEY',
  setting: 'GEMINI_API_KEY',
  section: 'gen-ai',
  label: 'Google Gemini',
  help: 'API key. The first model the site asks to write.',
  state: 'never',
  generatable: false,
  hasLivenessCheck: true,
  lastWriteAt: null,
  lastWriteBy: null,
  lastOkAt: null,
  lastFailAt: null,
  lastFailStatus: null,
  ...overrides,
});

const payload = (secrets) => ({
  success: true,
  sections: [{ id: 'gen-ai', title: 'Gen AI', blurb: 'Models that write and draw.' }],
  secrets,
});

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue(payload([item()]));
  sendJSON.mockReset().mockResolvedValue({ success: true, message: 'Stored.' });
  toast.mockReset();
});

describe('the list', () => {
  it('loads status once auth is ready and shows the credential under its group', async () => {
    // The heading comes from SERVICE_GROUPS, not from the API's sections - one
    // taxonomy drives both, so a key appears under the same words as the
    // service it belongs to.
    renderKeys();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Gen AI' })).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith('cms/secrets');
    expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy();
  });

  it('hides a group that has nothing in it rather than showing an empty heading', async () => {
    getJSON.mockResolvedValue({
      success: true,
      sections: [
        { id: 'gen-ai', title: 'Gen AI', blurb: 'Models that write and draw.' },
        { id: 'ghost', title: 'Empty Section', blurb: 'Nothing here.' },
      ],
      secrets: [item()],
    });
    renderKeys();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Gen AI' })).toBeTruthy());
    expect(screen.queryByText('Empty Section')).toBeNull();
    expect(screen.queryByText('Cloud')).toBeNull();
  });

  it('names the services that use a key, and keeps a claimed key on this tab', async () => {
    getJSON.mockResolvedValue(
      payload([
        item({ secret: 'PUBLER-API-KEY', section: 'communication', label: 'Publer — API key' }),
      ])
    );
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Publer — API key' })).toBeTruthy()
    );
    expect(screen.getByRole('heading', { name: 'Communication' })).toBeTruthy();
    expect(screen.getByText('Publer · API key')).toBeTruthy();
    expect(screen.getByLabelText('New value for Publer — API key')).toBeTruthy();
  });

  it('shows a key whose section no group knows under Other credentials', async () => {
    getJSON.mockResolvedValue({
      success: true,
      sections: [{ id: 'brand-new', title: 'Brand new', blurb: 'Just added.' }],
      secrets: [item({ secret: 'NEW-KEY', section: 'brand-new', label: 'New thing' })],
    });
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Other credentials' })).toBeTruthy()
    );
    expect(screen.getByRole('heading', { name: 'Brand new' })).toBeTruthy();
    expect(screen.getByLabelText('New value for New thing')).toBeTruthy();
  });

  it('never renders a secret value, even one that arrived in the response', async () => {
    // The route has no read path for a value. This pins the page's half: a
    // row renders the fields it names, so a stray field cannot leak.
    const LEAK = 'sk-live-THIS-MUST-NEVER-RENDER-0123456789';
    getJSON.mockResolvedValue(
      payload([
        item({
          value: LEAK,
          secretValue: LEAK,
          state: 'live',
          lastWriteAt: '2026-09-01T00:00:00Z',
        }),
      ])
    );
    const { container } = renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );

    expect(container.innerHTML).not.toContain(LEAK);
    for (const input of container.querySelectorAll('input:not([type="checkbox"])')) {
      expect(input.value).toBe('');
      expect(input.getAttribute('type')).toBe('password');
    }
    // It only ever asks for status.
    expect(getJSON.mock.calls.map(([route]) => route)).toEqual(['cms/secrets']);
  });
});

describe('writing a key', () => {
  it('PUTs to the same route it read from', async () => {
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );

    fireEvent.change(screen.getByLabelText('New value for Google Gemini'), {
      target: { value: 'sk-a-real-looking-key' },
    });
    fireEvent.submit(screen.getByLabelText('New value for Google Gemini').closest('form'));

    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/secrets', 'PUT', {
        secret: 'GEMINI-API-KEY',
        value: 'sk-a-real-looking-key',
      })
    );
  });

  it('generates without a value, through the same route', async () => {
    getJSON.mockResolvedValue(payload([item({ generatable: true })]));
    renderKeys();
    fireEvent.click(await screen.findByTitle(/Make a random value/));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/secrets', 'PUT', {
        secret: 'GEMINI-API-KEY',
        generate: true,
      })
    );
  });

  it('surfaces the API’s own message rather than inventing one', async () => {
    sendJSON.mockResolvedValue({
      success: true,
      message: 'Stored. It goes live within 24 hours or at the next deploy (HTTP 403).',
    });
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );

    const input = screen.getByLabelText('New value for Google Gemini');
    fireEvent.change(input, { target: { value: 'a-real-looking-value' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: expect.stringContaining('within 24 hours') })
      )
    );
  });

  it('reports a refused write without clearing the field', async () => {
    sendJSON.mockRejectedValue(new Error('that looks like a placeholder'));
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );

    const input = screen.getByLabelText('New value for Google Gemini');
    fireEvent.change(input, { target: { value: 'changeme' } });
    fireEvent.submit(input.closest('form'));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
    );
    expect(input.value).toBe('changeme');
  });

  it('sends one write at a time, however many rows are submitted', async () => {
    getJSON.mockResolvedValue(
      payload([item(), item({ secret: 'OPENAI-API-KEY', label: 'OpenAI', section: 'gen-ai' })])
    );
    let finish;
    sendJSON.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderKeys();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'OpenAI' })).toBeTruthy());

    for (const label of ['Google Gemini', 'OpenAI']) {
      const input = screen.getByLabelText(`New value for ${label}`);
      fireEvent.change(input, { target: { value: 'a-real-looking-value' } });
      fireEvent.submit(input.closest('form'));
    }
    finish({ success: true, message: 'Stored.' });

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(sendJSON).toHaveBeenCalledTimes(1);
  });

  it('reloads the status after a write', async () => {
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );
    const input = screen.getByLabelText('New value for Google Gemini');
    fireEvent.change(input, { target: { value: 'a-real-looking-value' } });
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });
});

describe('loading', () => {
  it('shows the error in the tab when status cannot be read', async () => {
    getJSON.mockRejectedValue(new Error('HTTP 403 from cms/secrets'));
    renderKeys();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/HTTP 403/));
  });

  it('clears the rows when a refresh fails, rather than leaving lights that are no longer true', async () => {
    renderKeys();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Google Gemini' })).toBeTruthy()
    );

    getJSON.mockRejectedValue(new Error('HTTP 401'));
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/HTTP 401/));
    expect(screen.queryByText('Google Gemini')).toBeNull();
  });

  it('lets only the newest load land, so a slow first answer cannot overwrite a refresh', async () => {
    let slow;
    getJSON
      .mockReturnValueOnce(new Promise((resolve) => (slow = resolve)))
      .mockResolvedValueOnce(payload([item({ label: 'Fresh' })]));
    renderKeys();
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Fresh' })).toBeTruthy());

    slow(payload([item({ label: 'Stale' })]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Stale')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Fresh' })).toBeTruthy();
  });
});

const heading = (name) => screen.findByRole('heading', { name });
const names = () => screen.queryAllByRole('heading', { level: 3 }).map((node) => node.textContent);

describe('the filters', () => {
  const rows = [
    item({ secret: 'GEMINI-API-KEY', label: 'Google Gemini', state: 'live' }),
    item({ secret: 'OPENAI-API-KEY', label: 'OpenAI', state: 'pending' }),
    item({
      secret: 'YOUTUBE-API-KEY',
      label: 'YouTube Data API',
      section: 'content',
      state: 'pending',
    }),
    item({ secret: 'BEE-API-TOKEN', label: 'Bee token', section: 'content', state: 'failing' }),
    item({
      secret: 'TELEGRAM-CHAT-ID',
      label: 'Telegram chat',
      section: 'communication',
      state: 'never',
    }),
  ];
  const pick = (menu, option) => {
    const group = screen.getByRole('group', { name: `${menu} filter` });
    fireEvent.click(within(group).getByRole('button'));
    fireEvent.click(within(group).getByRole('checkbox', { name: new RegExp(`^${option}`) }));
    fireEvent.click(within(group).getByRole('button'));
  };
  const light = (name) =>
    within(screen.getByRole('group', { name: 'Filter by status' })).getByRole('button', { name });

  beforeEach(async () => {
    getJSON.mockResolvedValue(payload(rows));
    renderKeys();
    await heading('OpenAI');
  });

  it('count every key at first, the four lab-host keys included', () => {
    expect(screen.getByText('Showing 8 of 8 keys')).toBeTruthy();
    expect(light('Active 1')).toHaveAttribute('aria-pressed', 'false');
    expect(light('Kept elsewhere 4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Clear all filters/ })).toBeNull();
  });

  it('show one status from its light, and add a second to it', () => {
    fireEvent.click(light('Pending 2'));
    expect(names()).toEqual(['YouTube Data API', 'OpenAI']);
    expect(light('Pending 2')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(light('Error 1'));
    expect(screen.getByText('Showing 3 of 8 keys')).toBeTruthy();
  });

  it('combine: any choice within a filter, every filter together', () => {
    pick('Vendor', 'Google');
    expect(names()).toEqual(['YouTube Data API', 'Google Gemini']);
    // The lights now count only what the vendor leaves.
    expect(light('Pending 1')).toBeTruthy();
    fireEvent.click(light('Pending 1'));
    expect(names()).toEqual(['YouTube Data API']);
    pick('Vendor', 'OpenAI');
    expect(names()).toEqual(['YouTube Data API', 'OpenAI']);
  });

  it('work by type and by service', () => {
    pick('Type', 'ID');
    expect(names()).toEqual(['Telegram chat']);
    fireEvent.click(screen.getByRole('button', { name: /Clear all filters/ }));
    pick('Service', 'Agent Vault');
    expect(names()).toEqual([
      'Agent Vault Meta Koda Key',
      'Agent Vault Claude Duet Key',
      'Agent Vault Token',
      'Agent Vault Gemini Key',
    ]);
  });

  it('say when nothing matches, and clear in one press', () => {
    pick('Vendor', 'OpenAI');
    fireEvent.click(light('Active 0'));
    expect(screen.getByText(/No key matches all of these filters/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Clear all filters/ }));
    expect(screen.getByText('Showing 8 of 8 keys')).toBeTruthy();
  });

  it('close on Escape, with the focus back on the button', () => {
    const group = screen.getByRole('group', { name: 'Type filter' });
    const button = within(group).getByRole('button');
    fireEvent.click(button);
    fireEvent.keyDown(within(group).getAllByRole('checkbox')[0], { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });
});

describe('immediate activation', () => {
  const ready = { available: true, checkedWith: [], unavailableReason: null, last: null };
  const answer = (enabled, overrides = {}) => ({
    ...payload([item({ state: 'pending', activation: ready, ...overrides })]),
    activation: { enabled, updatedAt: null },
  });
  const activateButton = () => screen.queryByRole('button', { name: 'Activate Google Gemini now' });

  it('is not on the page of a server that does not know it', async () => {
    getJSON.mockResolvedValue(payload([item({ state: 'pending' })]));
    renderKeys();
    await heading('Google Gemini');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(activateButton()).toBeNull();
  });

  it('shows only the switch while it is off, and turns on from it', async () => {
    getJSON.mockResolvedValue(answer(false));
    renderKeys();
    await heading('Google Gemini');
    expect(activateButton()).toBeNull();
    getJSON.mockResolvedValue(answer(true));
    fireEvent.click(screen.getByRole('switch', { name: /Immediate activation: off/ }));
    await waitFor(() => expect(activateButton()).toBeTruthy());
    expect(sendJSON).toHaveBeenCalledWith('cms/secrets/activation', 'PUT', { enabled: true });
  });

  it('activates a waiting key and shows it active without a page refresh', async () => {
    getJSON.mockResolvedValue(answer(true));
    renderKeys();
    await heading('Google Gemini');
    sendJSON.mockResolvedValue({
      activated: true,
      message: 'Google Gemini accepted the key. In use now.',
    });
    getJSON.mockResolvedValue(answer(true, { state: 'live' }));
    fireEvent.click(activateButton());
    fireEvent.click(activateButton());
    await waitFor(() => expect(screen.getByRole('img', { name: 'Active' })).toBeTruthy());
    expect(sendJSON.mock.calls).toEqual([
      ['cms/secrets/activation', 'POST', { secret: 'GEMINI-API-KEY' }],
    ]);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Google Gemini is active' })
    );
  });

  it('says why a refused key was not activated', async () => {
    getJSON.mockResolvedValue(answer(true));
    renderKeys();
    await heading('Google Gemini');
    sendJSON.mockResolvedValue({
      activated: false,
      message: 'Google Gemini refused the key (HTTP 400).',
    });
    fireEvent.click(activateButton());
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Google Gemini was not activated',
        description: 'Google Gemini refused the key (HTTP 400).',
        variant: 'destructive',
      })
    );
  });

  const saveOne = async (response) => {
    getJSON.mockResolvedValue(response);
    renderKeys();
    await heading('Google Gemini');
    const input = screen.getByLabelText('New value for Google Gemini');
    fireEvent.change(input, { target: { value: 'a-real-looking-value' } });
    fireEvent.submit(input.closest('form'));
    await waitFor(() => expect(input.value).toBe(''));
    return sendJSON.mock.calls.map(([route, method]) => `${method} ${route}`);
  };

  it('follows a save by itself while it is on', async () => {
    expect(await saveOne(answer(true))).toEqual(['PUT cms/secrets', 'POST cms/secrets/activation']);
  });

  it('does not follow a save while it is off, or for half of a pair', async () => {
    expect(await saveOne(answer(false))).toEqual(['PUT cms/secrets']);
  });

  it('waits for the other half of a pair', async () => {
    const pair = { ...ready, checkedWith: ['SOME-OTHER-KEY'] };
    expect(await saveOne(answer(true, { activation: pair }))).toEqual(['PUT cms/secrets']);
  });
});

describe('when an activation does not go to plan', () => {
  const waiting = item({
    state: 'pending',
    activation: { available: true, checkedWith: [], last: null },
  });
  const show = async (rows) => {
    getJSON.mockResolvedValue({ ...payload(rows), activation: { enabled: true } });
    renderKeys();
    await heading('Google Gemini');
  };

  it('reads the status again after an error, because the server may have finished', async () => {
    await show([waiting]);
    const before = getJSON.mock.calls.length;
    sendJSON.mockRejectedValue(new Error('timed out'));
    fireEvent.click(screen.getByRole('button', { name: 'Activate Google Gemini now' }));
    await waitFor(() => expect(getJSON.mock.calls.length).toBe(before + 1));
  });

  it('says so when another key is pressed meanwhile', async () => {
    await show([waiting, { ...waiting, secret: 'OPENAI-API-KEY', label: 'OpenAI' }]);
    sendJSON.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Activate Google Gemini now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Activate OpenAI now' }));
    expect(sendJSON).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Another key is still being handled' })
    );
  });
});

describe('Test connection', () => {
  it('runs the service’s own test and reports it, apart from activation', async () => {
    getJSON.mockResolvedValue(payload([item({ state: 'live' })]));
    const tests = {
      testing: new Set(),
      persisted: { gemini: { lastFailAt: '2026-12-29T00:00:00Z', lastError: 'x' } },
      ensurePersisted: vi.fn(),
      runTest: vi.fn(async () => ({ ok: true, message: 'Answered in 300 ms.' })),
    };
    renderKeys({ tests });
    await heading('Google Gemini');
    expect(tests.ensurePersisted).toHaveBeenCalled();
    expect(screen.getByText(/checked .*: failed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Test connection for Google Gemini' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Google Gemini answered' })
      )
    );
    expect(tests.runTest).toHaveBeenCalledWith(expect.objectContaining({ id: 'gemini' }));
    expect(sendJSON).not.toHaveBeenCalled();
  });
});
