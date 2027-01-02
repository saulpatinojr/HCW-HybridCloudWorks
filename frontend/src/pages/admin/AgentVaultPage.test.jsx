/**
 * The Agent vault page (ADR 0057): what it shows, that a refused save keeps
 * the owner's text, and that a switch shows what the lab host answered.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { CONTROL, NOTE, VAULT } from '@/components/admin/agent-vault/fixture';

const api = {
  readVault: vi.fn(),
  readVaultNote: vi.fn(),
  saveVaultNote: vi.fn(),
  setVaultSwitches: vi.fn(),
};
vi.mock('@/lib/agentVault', () => ({
  NOT_CONFIGURED: 'AGENT_NOTES_NOT_CONFIGURED',
  NOT_DEPLOYED: 'AGENT_NOTES_NOT_DEPLOYED',
  isUnconfirmed: (error) => error.code === 'SAVE_NOT_CONFIRMED',
  ...Object.fromEntries(
    ['readVault', 'readVaultNote', 'saveVaultNote', 'setVaultSwitches'].map((name) => [
      name,
      (...args) => api[name](...args),
    ])
  ),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
const toast = vi.fn();
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: AgentVaultPage } = await import('./AgentVaultPage');

const open = (tab = 'now') =>
  render(
    <MemoryRouter initialEntries={[`/admin/agent-vault?tab=${tab}`]}>
      <AgentVaultPage />
    </MemoryRouter>
  );

const refusal = (message, code) => Object.assign(new Error(message), { code });

beforeEach(() => {
  vi.clearAllMocks();
  api.readVault.mockResolvedValue(VAULT);
  api.readVaultNote.mockResolvedValue(NOTE);
  api.saveVaultNote.mockImplementation(async (note) => ({ note: { ...NOTE, ...note } }));
});

describe('before there is anything to show', () => {
  it('says the page needs its key, with the place to put it', async () => {
    api.readVault.mockRejectedValue(refusal('No key.', 'AGENT_NOTES_NOT_CONFIGURED'));
    open();
    expect(await screen.findByText('This page needs its key first')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Keys/ })).toHaveAttribute(
      'href',
      '/admin/integrations?tab=keys'
    );
  });

  it('says it waits for the server when the server is an older one', async () => {
    api.readVault.mockRejectedValue(refusal('Not there.', 'AGENT_NOTES_NOT_DEPLOYED'));
    open();
    expect(
      await screen.findByText('This page works after the next server deploy')
    ).toBeInTheDocument();
  });

  it('says why a read failed, and reads again', async () => {
    api.readVault.mockRejectedValueOnce(refusal('The lab host did not answer.'));
    open();
    expect(await screen.findByText('The lab host did not answer.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Muse Koda')).toBeInTheDocument();
  });

  it('keeps the switches when only the notes fail', async () => {
    api.readVault.mockResolvedValue({ ...VAULT, now: [], paths: [], notesError: 'Notes down.' });
    open();
    expect(await screen.findByText('Notes down.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(screen.getByText('Claude Duet was refused')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Controls' }));
    expect(screen.getAllByRole('switch')).toHaveLength(4);
  });
});

describe('Now and Activity', () => {
  it('shows each agent by its full name, what it may do, and its note as words', async () => {
    open();
    expect(await screen.findByText('Claude Duet')).toBeInTheDocument();
    expect(screen.getByText('Reading and writing')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText('Working on:').tagName).toBe('STRONG');
    expect(screen.getByText('Claude Duet has no Now note yet')).toBeInTheDocument();
  });

  it('draws no HTML and no picture from a note', async () => {
    api.readVaultNote.mockResolvedValue({
      ...NOTE,
      body: 'Before <b id="x">bold</b> ![pic](https://example.com/p.png) after',
    });
    open('activity');
    fireEvent.click(await screen.findByRole('button', { name: 'Open One' }));
    const dialog = await screen.findByRole('dialog', { name: 'One' });
    expect(await within(dialog).findByText(/Before/)).toBeInTheDocument();
    expect(dialog.querySelector('img, b')).toBeNull();
    expect(api.readVaultNote).toHaveBeenCalledWith('Decisions/One.md');
  });

  it('shows where a link in a note really goes, and draws no link into the site', async () => {
    api.readVaultNote.mockResolvedValue({
      ...NOTE,
      body: '[https://hybridcloudworks.com](https://evil.example/x) and [settings](/admin/settings)',
    });
    open('activity');
    fireEvent.click(await screen.findByRole('button', { name: 'Open One' }));
    const link = await screen.findByRole('link', { name: 'https://hybridcloudworks.com' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('(https://evil.example/x)')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'settings' })).not.toBeInTheDocument();
  });

  it('finds any note by its name, and lists what was refused and why', async () => {
    open('activity');
    expect(await screen.findByText('Claude Duet was refused')).toBeInTheDocument();
    expect(screen.getByText('Claude may read this note but not change it.')).toBeInTheDocument();
    expect(screen.getByText('Claude Duet was paused')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Find a note by name or folder'), {
      target: { value: 'claude/' },
    });
    expect(screen.getByRole('button', { name: 'Open First' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open One' })).not.toBeInTheDocument();
  });
});

describe('Direction', () => {
  const body = () => screen.findByLabelText('What you want them to know');

  it('saves a change over the version it opened, then reads the vault again', async () => {
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Priorities' }));
    fireEvent.change(await body(), { target: { value: 'New words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.readVault).toHaveBeenCalledTimes(2));
    expect(api.saveVaultNote).toHaveBeenCalledWith({
      path: NOTE.path,
      body: 'New words',
      version: 'v1',
    });
  });

  it('keeps the typed text when a save is refused', async () => {
    api.saveVaultNote.mockRejectedValue(refusal('This note changed after you opened it.'));
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Priorities' }));
    fireEvent.change(await body(), { target: { value: 'My words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0].description).toBe('This note changed after you opened it.');
    expect(await body()).toHaveValue('My words');
  });

  it('says a save is not confirmed, keeps the text and reads the list again', async () => {
    api.saveVaultNote.mockRejectedValue(refusal('No answer came.', 'SAVE_NOT_CONFIRMED'));
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Priorities' }));
    fireEvent.change(await body(), { target: { value: 'My words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.readVault).toHaveBeenCalledTimes(2));
    expect(toast.mock.calls[0][0].title).toBe('The save is not confirmed');
    expect(await body()).toHaveValue('My words');
  });

  it('moves the focus into the form and back to the list', async () => {
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'New note' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Open Priorities' }));
    // The note is read first, so the form is drawn outside this test's own click, and React
    // moves the focus just after the box appears. Wait for the focus, not only for the box.
    const box = await body();
    await waitFor(() => expect(box).toHaveFocus());
  });

  it('does not ask about leaving when a link only changes the tab', async () => {
    window.history.replaceState(null, '', '/admin/agent-vault?tab=direction');
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Priorities' }));
    fireEvent.change(await body(), { target: { value: 'Half a thought' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Now' }));
    fireEvent.click(screen.getAllByRole('link', { name: /Change/ })[0]);
    expect(screen.queryByText('Leave this page?')).not.toBeInTheDocument();
    expect(await screen.findAllByRole('switch')).toHaveLength(4);
    window.history.replaceState(null, '', '/');
  });

  it('keeps what is typed through a change of tab and a read that fails', async () => {
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'Open Priorities' }));
    fireEvent.change(await body(), { target: { value: 'Half a thought' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Now' }));
    api.readVault.mockRejectedValueOnce(refusal('The lab host did not answer.'));
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(await screen.findByText('This is what was read before')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Direction' }));
    expect(await body()).toHaveValue('Half a thought');
  });

  it('counts a save that could not be read back as saved', async () => {
    api.saveVaultNote.mockResolvedValue({ ok: true, note: null });
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Plan' } });
    fireEvent.change(await body(), { target: { value: 'Go' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByRole('button', { name: 'New note' })).toBeInTheDocument();
    expect(api.saveVaultNote).toHaveBeenCalledWith({
      path: 'From Owner/Plan.md',
      body: 'Go',
      version: null,
    });
  });

  it('refuses a name already used or with a slash, and asks before dropping text', async () => {
    open('direction');
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
    const name = screen.getByLabelText('Name');
    fireEvent.change(await body(), { target: { value: 'Go' } });
    for (const [typed, reason] of [
      ['priorities', /already have/],
      ['a/b', /slashes/],
    ]) {
      fireEvent.change(name, { target: { value: typed } });
      expect(screen.getByText(reason)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Close without saving?')).toBeInTheDocument();
  });
});

describe('Controls', () => {
  it('pauses an agent and shows what the lab host answered', async () => {
    api.setVaultSwitches.mockResolvedValue({
      ...CONTROL,
      agents: [{ agent: 'Koda', paused: true, writes: true }, CONTROL.agents[1]],
    });
    open('controls');
    fireEvent.click(await screen.findByRole('switch', { name: 'Muse Koda: Use the vault' }));
    await waitFor(() => expect(screen.getAllByText('Paused')).toHaveLength(2));
    expect(api.setVaultSwitches).toHaveBeenCalledWith({ agent: 'Koda', paused: true });
    expect(screen.getByRole('switch', { name: 'Muse Koda: Use the vault' })).not.toBeChecked();
  });

  it('does not show a pause as undone when an older read arrives after it', async () => {
    open('controls');
    const koda = await screen.findByRole('switch', { name: 'Muse Koda: Use the vault' });
    let arrive;
    api.readVault.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    api.setVaultSwitches.mockResolvedValue({
      ...CONTROL,
      agents: [{ agent: 'Koda', paused: true, writes: true }, CONTROL.agents[1]],
    });
    fireEvent.click(koda);
    await waitFor(() => expect(koda).not.toBeChecked());
    await act(async () => arrive({ ...VAULT }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read again' })).toBeEnabled());
    expect(screen.getByRole('switch', { name: 'Muse Koda: Use the vault' })).not.toBeChecked();
  });

  it('allows one change at a time, also after a look at another tab', async () => {
    api.setVaultSwitches.mockReturnValue(new Promise(() => {}));
    open('controls');
    fireEvent.click(await screen.findByRole('switch', { name: 'Muse Koda: Use the vault' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Controls' }));
    for (const each of screen.getAllByRole('switch')) expect(each).toBeDisabled();
  });

  it('reads what holds now when a switch could not be saved', async () => {
    api.setVaultSwitches.mockRejectedValue(refusal('The switch could not be saved.'));
    open('controls');
    fireEvent.click(await screen.findByRole('switch', { name: 'Claude Duet: Write notes' }));
    await waitFor(() => expect(api.readVault).toHaveBeenCalledTimes(2));
  });

  it('shows Gemini with the same two switches, and in Now, once the lab host names it', async () => {
    const gemini = { agent: 'Gemini', paused: false, writes: false };
    const control = { ...CONTROL, agents: [...CONTROL.agents, gemini] };
    api.readVault.mockResolvedValue({ ...VAULT, control });
    api.setVaultSwitches.mockResolvedValue(control);
    open('controls');
    fireEvent.click(await screen.findByRole('switch', { name: 'Google Gemini: Write notes' }));
    await waitFor(() =>
      expect(api.setVaultSwitches).toHaveBeenCalledWith({ agent: 'Gemini', writes: true })
    );
    expect(screen.getByText('Reading only')).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(6);
    fireEvent.click(screen.getByRole('tab', { name: 'Now' }));
    expect(screen.getByText('Google Gemini has no Now note yet')).toBeInTheDocument();
  });

  it('leaves out the switch that a server from before Gemini could write would refuse', async () => {
    const old = { agent: 'Gemini', paused: false, writes: false, readsOnly: true };
    const control = { ...CONTROL, agents: [...CONTROL.agents, old] };
    api.readVault.mockResolvedValue({ ...VAULT, control });
    open('controls');
    expect(
      await screen.findByRole('switch', { name: 'Google Gemini: Use the vault' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'Google Gemini: Write notes' })
    ).not.toBeInTheDocument();
    // That server never reads Gemini's Now note, so the page doesn't say there is none.
    fireEvent.click(screen.getByRole('tab', { name: 'Now' }));
    expect(screen.getByText('Muse Koda')).toBeInTheDocument();
    expect(screen.queryByText(/Google Gemini/)).not.toBeInTheDocument();
  });

  it('says when the lab host’s own setting keeps them all from writing', async () => {
    api.readVault.mockResolvedValue({ ...VAULT, control: { ...CONTROL, writesOn: false } });
    open('controls');
    expect(await screen.findByText('Writing is off for every agent')).toBeInTheDocument();
    expect(screen.getByText('Reading only')).toBeInTheDocument();
  });
});
