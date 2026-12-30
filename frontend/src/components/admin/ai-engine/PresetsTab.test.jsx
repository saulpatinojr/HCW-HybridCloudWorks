/**
 * The Presets tab: a preview before anything is stored, one action to apply,
 * the earlier version kept and put back, and one plain line against a server
 * that does not have these routes yet.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const getJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...a) => getJSON(...a),
  sendJSON: (...a) => sendJSON(...a),
}));

const { default: PresetsTab } = await import('./PresetsTab.jsx');

const PROVIDERS = [
  { id: 'anthropic', name: 'Claude' },
  { id: 'foundry', name: 'Microsoft Foundry' },
];

const LISTS = {
  presets: [
    {
      id: 'site-defaults',
      name: 'Site defaults',
      about: 'Every task goes back to the order the site ships with.',
      builtIn: true,
    },
    {
      id: 'backup-first',
      name: 'Backup first',
      about: 'Every task asks its backup first.',
      builtIn: true,
    },
    {
      id: 'p1',
      name: 'My usual',
      about: '',
      builtIn: false,
      createdAt: '2026-12-30T10:00:00.000Z',
      createdBy: 'owner@example.test',
    },
  ],
  history: [
    {
      id: 'h1',
      at: '2026-12-30T11:00:00.000Z',
      by: 'owner@example.test',
      kind: 'preset',
      label: 'Backup first',
    },
  ],
  updatedAt: 'r1',
};

const PREVIEW = {
  success: true,
  updatedAt: 'r1',
  label: 'Backup first',
  changed: 1,
  errors: [],
  priority: { before: [], after: [], changed: false },
  tasks: [
    {
      task: 'forgeDrafting',
      label: 'Forge drafting',
      group: 'writing',
      changed: true,
      kept: null,
      only: null,
      turnedAway: [],
      before: [
        { provider: 'anthropic', model: 'claude-sonnet-5-6' },
        { provider: 'foundry', model: 'gpt-5-mini' },
      ],
      after: [
        { provider: 'foundry', model: 'gpt-5-mini' },
        { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      ],
    },
    {
      task: 'draftWriter',
      label: 'Draft writer',
      group: 'writing',
      changed: false,
      kept: { code: 'one-provider' },
      only: ['anthropic'],
      turnedAway: [],
      before: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
      after: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
    },
  ],
};

const failure = (status, message) => Object.assign(new Error(message), { status });

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue(LISTS);
  sendJSON.mockReset();
});

const renderTab = () => render(<PresetsTab providers={PROVIDERS} />);
const row = (id) => document.querySelector(`[data-preset="${id}"]`);

describe('PresetsTab', () => {
  it('lists the presets and the earlier versions from one read', async () => {
    renderTab();
    expect(await screen.findByText('Site defaults')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledTimes(1);
    expect(getJSON).toHaveBeenCalledWith('cms/ai-routing/presets');
    expect(within(row('backup-first')).getByText(/built in/)).toBeInTheDocument();
    expect(within(row('p1')).getByText(/saved by you/)).toBeInTheDocument();
    // A built-in preset has no Delete.
    expect(within(row('site-defaults')).queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(document.querySelector('[data-history="h1"]')).toHaveTextContent(
      'before the preset “Backup first” was applied'
    );
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('shows a preview first, with what changes, what stays and why, and stores only on Apply', async () => {
    sendJSON.mockImplementation(async (route) =>
      route.endsWith('/preview') ? PREVIEW : { success: true, updatedAt: 'r2', kept: true }
    );
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Backup first' }));
    const panel = await screen.findByTestId('preset-preview');
    await within(panel).findByTestId('preview-summary');
    expect(sendJSON).toHaveBeenCalledTimes(1);
    expect(sendJSON).toHaveBeenCalledWith(
      'cms/ai-routing/presets/backup-first/preview',
      'POST',
      {}
    );
    expect(within(panel).getByTestId('preview-summary')).toHaveTextContent(
      '1 task would change. Nothing is stored until you press Apply.'
    );
    const drafting = panel.querySelector('[data-preview-task="forgeDrafting"]');
    expect(drafting).toHaveTextContent(
      'Today: Claude (claude-sonnet-5-6), then Microsoft Foundry (gpt-5-mini)'
    );
    expect(drafting).toHaveTextContent(
      'After: Microsoft Foundry (gpt-5-mini), then Claude (claude-sonnet-5-6)'
    );
    const writer = panel.querySelector('[data-preview-task="draftWriter"]');
    expect(writer).toHaveTextContent('stays the same');
    expect(writer).toHaveTextContent('It has one provider, so there is no backup to put first.');

    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenLastCalledWith(
        'cms/ai-routing/presets/backup-first/apply',
        'POST',
        { updatedAt: 'r1' }
      )
    );
    expect(await screen.findByTestId('presets-notice')).toHaveTextContent(
      'Stored. The next AI call uses it. The version it replaced is under Earlier versions.'
    );
    expect(screen.queryByTestId('preset-preview')).toBeNull();
    // The lists are read again after the change.
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it('keeps Apply off when nothing would change or the save would be refused', async () => {
    sendJSON.mockResolvedValue({
      ...PREVIEW,
      changed: 1,
      errors: ['tasks.telegram: this task would have no model'],
    });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Site defaults' }));
    const panel = await screen.findByTestId('preset-preview');
    expect(
      await within(panel).findByText('tasks.telegram: this task would have no model')
    ).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('previews an undo and puts the earlier version back against the date the preview gave', async () => {
    sendJSON.mockImplementation(async (route) =>
      route.endsWith('/preview')
        ? { ...PREVIEW, updatedAt: 'r7' }
        : { success: true, updatedAt: 'r8', kept: true }
    );
    renderTab();
    await screen.findByText('Site defaults');
    fireEvent.click(
      within(document.querySelector('[data-history="h1"]')).getByRole('button', {
        name: /Preview putting back/,
      })
    );
    const panel = await screen.findByTestId('preset-preview');
    fireEvent.click(await within(panel).findByRole('button', { name: 'Put it back' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenLastCalledWith('cms/ai-routing/history/h1/restore', 'POST', {
        updatedAt: 'r7',
      })
    );
  });

  it('says so and reloads when the choices were changed elsewhere since the preview (409)', async () => {
    sendJSON.mockImplementation(async (route) => {
      if (route.endsWith('/preview')) return PREVIEW;
      throw failure(409, 'changed');
    });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Backup first' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    expect(await screen.findByTestId('presets-notice')).toHaveTextContent(
      'changed in another window since this preview. Nothing was stored'
    );
    expect(screen.queryByTestId('preset-preview')).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it('says, in the server’s own words, when nothing was changed because the earlier version could not be kept', async () => {
    sendJSON.mockImplementation(async (route) => {
      if (route.endsWith('/preview')) return PREVIEW;
      throw failure(
        503,
        'The earlier version could not be kept for undo, so nothing was changed. Try again in a moment.'
      );
    });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Backup first' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    expect(await screen.findByTestId('presets-notice')).toHaveTextContent(
      'The earlier version could not be kept for undo, so nothing was changed.'
    );
    // The preview stays open, so Apply can be pressed again.
    expect(screen.getByTestId('preset-preview')).toBeInTheDocument();
  });

  it('warns above the list, and on each task, when a change would take a backup step away', async () => {
    sendJSON.mockResolvedValue({
      ...PREVIEW,
      removesFallback: 1,
      tasks: [
        { ...PREVIEW.tasks[0], removes: { providers: ['foundry'], list: true } },
        PREVIEW.tasks[1],
      ],
    });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview My usual' }));
    const panel = await screen.findByTestId('preset-preview');
    expect(await within(panel).findByTestId('preview-removes')).toHaveTextContent(
      '1 task would lose a backup step. Each is marked below.'
    );
    expect(within(panel).getByTestId('removes-forgeDrafting')).toHaveTextContent(
      'This task would lose a backup: Microsoft Foundry. The Priority list would no longer follow its order.'
    );
    expect(within(panel).queryByTestId('removes-draftWriter')).toBeNull();
  });

  it('shows no such warning when nothing is taken away', async () => {
    sendJSON.mockResolvedValue({ ...PREVIEW, removesFallback: 0 });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Backup first' }));
    const panel = await screen.findByTestId('preset-preview');
    await within(panel).findByTestId('preview-summary');
    expect(within(panel).queryByTestId('preview-removes')).toBeNull();
  });

  it('saves today’s choices under a name, and deletes a saved preset only on the second press', async () => {
    sendJSON.mockResolvedValue({ success: true, preset: { id: 'p2', name: 'Weekend' } });
    renderTab();
    await screen.findByText('Site defaults');
    expect(screen.getByRole('button', { name: 'Save preset' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Save today’s choices as a preset'), {
      target: { value: ' Weekend ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/ai-routing/presets', 'POST', { name: 'Weekend' })
    );
    expect(await screen.findByTestId('presets-notice')).toHaveTextContent('Saved as “Weekend”.');

    sendJSON.mockClear();
    fireEvent.click(within(row('p1')).getByRole('button', { name: 'Delete My usual' }));
    expect(sendJSON).not.toHaveBeenCalled();
    fireEvent.click(within(row('p1')).getByRole('button', { name: 'Delete My usual for good' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/ai-routing/presets/p1', 'DELETE')
    );
  });

  it('shows the API’s own sentence when a name is refused', async () => {
    sendJSON.mockRejectedValue(failure(400, 'There is already a preset called "Backup first".'));
    renderTab();
    await screen.findByText('Site defaults');
    fireEvent.change(screen.getByLabelText('Save today’s choices as a preset'), {
      target: { value: 'Backup first' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save preset' }));
    expect(await screen.findByTestId('presets-notice')).toHaveTextContent(
      'There is already a preset called "Backup first".'
    );
  });
});

describe('against a server that does not have these routes yet', () => {
  it.each([404, 405])(
    'says so in one line and offers nothing to press (HTTP %s)',
    async (status) => {
      getJSON.mockRejectedValue(failure(status, 'cms/ai-routing/presets failed with HTTP 404.'));
      renderTab();
      const line = await screen.findByTestId('presets-not-yet');
      expect(line).toHaveTextContent('Presets and undo arrive with the next server update');
      expect(within(line).getByRole('link', { name: 'Tasks tab' })).toHaveAttribute(
        'href',
        '/admin/ai-engine?tab=routing'
      );
      // Only the question mark that explains the tab; nothing that would call the server.
      expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
        'About Presets',
      ]);
      expect(sendJSON).not.toHaveBeenCalled();
    }
  );

  it('says a real failure as a failure, with a retry', async () => {
    getJSON.mockRejectedValue(failure(500, 'The AI presets could not be read or changed.'));
    renderTab();
    expect(await screen.findByText('The presets could not be read')).toBeInTheDocument();
    expect(screen.queryByTestId('presets-not-yet')).toBeNull();
  });
});
