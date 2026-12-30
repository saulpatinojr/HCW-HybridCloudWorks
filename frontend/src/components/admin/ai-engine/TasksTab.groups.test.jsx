/**
 * The Tasks tab's groups: every task the server sends is still on the page,
 * once, under a heading; a group's "Set one order" saves the whole group in
 * one request through the same save as a single task; and a single task is
 * set exactly as before.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const getAiRouting = vi.fn();
const getEffectiveRouting = vi.fn();
const saveAiRouting = vi.fn();
const toast = vi.fn();

vi.mock('@/lib/aiEngine', () => ({
  aiEngine: {
    getAiRouting: (...a) => getAiRouting(...a),
    getEffectiveRouting: (...a) => getEffectiveRouting(...a),
    saveAiRouting: (...a) => saveAiRouting(...a),
    testAiTask: vi.fn(),
  },
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: TasksTab } = await import('./TasksTab.jsx');

const PROVIDERS = [
  { id: 'anthropic', name: 'Claude', enabled: true },
  { id: 'foundry', name: 'Microsoft Foundry', enabled: true },
  { id: 'openai', name: 'OpenAI', enabled: true },
];

const SELECTION = {
  version: 2,
  global: { priority: [{ provider: 'anthropic', model: null }] },
  tasks: { telegram: { mode: 'recommended' } },
  updatedAt: 'r1',
};

const task = (over) => ({
  description: 'd',
  route: 'r',
  modality: 'text',
  needs: ['text'],
  public: false,
  only: null,
  recommended: {
    provider: 'anthropic',
    model: 'claude-sonnet-5-6',
    reason: 'because',
    asOf: '2026-12-26',
  },
  entry: {
    mode: 'custom',
    chain: [
      { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      { provider: 'foundry', model: 'gpt-5-mini' },
    ],
    thenGlobal: false,
  },
  mode: 'custom',
  chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6', selection: 'custom' }],
  rejected: [],
  flags: [],
  ...over,
});

const EFFECTIVE = {
  tasks: {
    telegram: task({
      label: 'Telegram assistant',
      entry: { mode: 'recommended' },
      mode: 'recommended',
    }),
    forgeDrafting: task({ label: 'Forge drafting' }),
    draftWriter: task({
      label: 'Draft writer',
      only: ['anthropic'],
      entry: {
        mode: 'custom',
        chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
        thenGlobal: false,
      },
    }),
    pageOcr: task({ label: 'Page OCR', planned: true, recommended: null, chain: [] }),
    aTaskAddedLater: task({ label: 'Something new' }),
  },
  priority: [],
  availability: {
    keyed: ['anthropic', 'foundry', 'openai'],
    enabled: ['anthropic', 'foundry', 'openai'],
    disabled: [],
    media: [],
    capabilities: {
      anthropic: ['text', 'json'],
      foundry: ['text', 'json'],
      openai: ['text', 'json'],
    },
  },
  updatedAt: 'r1',
};

beforeEach(() => {
  getAiRouting.mockReset().mockResolvedValue({
    selection: SELECTION,
    migrated: false,
    catalogue: {},
    providers: ['anthropic', 'foundry', 'openai'],
    updatedAt: 'r1',
  });
  getEffectiveRouting.mockReset().mockResolvedValue(EFFECTIVE);
  saveAiRouting.mockReset().mockResolvedValue({ selection: SELECTION, updatedAt: 'r2' });
  toast.mockReset();
});

const renderTab = () => render(<TasksTab providers={PROVIDERS} catalog={null} />);
const group = (id) => document.querySelector(`[data-task-group="${id}"]`);

describe('the Tasks tab, grouped', () => {
  it('lists every task the server sent, once, under its heading, a task this build does not know included', async () => {
    renderTab();
    expect(await screen.findByRole('heading', { level: 3, name: /^Writing/ })).toBeInTheDocument();
    const rows = [...document.querySelectorAll('[data-task]')].map((el) =>
      el.getAttribute('data-task')
    );
    expect(rows.sort()).toEqual(Object.keys(EFFECTIVE.tasks).sort());
    expect(
      [...document.querySelectorAll('[data-task-group]')].map((el) =>
        el.getAttribute('data-task-group')
      )
    ).toEqual(['writing', 'own-tools', 'planned', 'other']);
    expect(within(group('writing')).getByText('Forge drafting')).toBeInTheDocument();
    expect(within(group('writing')).getByText('Draft writer')).toBeInTheDocument();
    expect(within(group('other')).getByText('Something new')).toBeInTheDocument();
    // A single task still has its own controls.
    expect(
      within(group('writing')).getByRole('button', { name: 'Save Forge drafting' })
    ).toBeInTheDocument();
    expect(
      within(group('writing')).getByRole('button', { name: 'Test Draft writer' })
    ).toBeInTheDocument();
  });

  it('offers no group order where nothing is connected', async () => {
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    expect(group('planned').querySelector('[data-group-order]')).toBeNull();
    expect(group('writing').querySelector('[data-group-order]')).not.toBeNull();
  });

  it('saves one order for the whole group in one request, leaving out a provider a locked task cannot use', async () => {
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    const writing = within(group('writing'));
    const add = writing.getByLabelText('Add a provider');
    fireEvent.change(add, { target: { value: 'foundry' } });
    fireEvent.change(writing.getByLabelText('Add a provider'), { target: { value: 'anthropic' } });

    const plan = writing.getByTestId('group-plan');
    expect(plan).toHaveTextContent(
      'Forge drafting: Microsoft Foundry (gpt-5-mini), then Claude (claude-sonnet-5-6). No Priority list behind it.'
    );
    expect(plan).toHaveTextContent(
      'Draft writer: Claude (claude-sonnet-5-6). No Priority list behind it. Left out for this task: Microsoft Foundry.'
    );

    fireEvent.click(writing.getByRole('button', { name: 'Save the order for Writing' }));
    await waitFor(() => expect(saveAiRouting).toHaveBeenCalledTimes(1));
    const [[sent]] = saveAiRouting.mock.calls;
    expect(sent.updatedAt).toBe('r1');
    expect(sent.change).toEqual({ kind: 'group', label: 'Writing' });
    expect(sent.tasks).toEqual({
      // Not in the group: untouched.
      telegram: { mode: 'recommended' },
      forgeDrafting: {
        mode: 'custom',
        chain: [
          { provider: 'foundry', model: 'gpt-5-mini' },
          { provider: 'anthropic', model: 'claude-sonnet-5-6' },
        ],
        thenGlobal: false,
      },
      draftWriter: {
        mode: 'custom',
        chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
        thenGlobal: false,
      },
    });
    expect(sent.global).toEqual(SELECTION.global);
  });

  it('keeps the Save button off until an order would change something, and says a refused save in the API’s words', async () => {
    saveAiRouting.mockRejectedValue(
      Object.assign(new Error('tasks.forgeDrafting: this task would have no model'), {
        status: 400,
      })
    );
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    const writing = within(group('writing'));
    expect(writing.getByRole('button', { name: 'Save the order for Writing' })).toBeDisabled();
    fireEvent.change(writing.getByLabelText('Add a provider'), { target: { value: 'openai' } });
    // OpenAI cannot serve the locked task, so it is not changed.
    expect(writing.getByTestId('group-plan')).toHaveTextContent(
      'Draft writer: Not changed: none of these providers can serve it.'
    );
    expect(writing.getByRole('button', { name: 'Save the order for Writing' })).toHaveTextContent(
      'Save for 1 task'
    );
    fireEvent.click(writing.getByRole('button', { name: 'Save the order for Writing' }));
    expect(await writing.findByTestId('group-error-writing')).toHaveTextContent(
      'this task would have no model'
    );
  });

  it('starts "then the Priority list" on for a group that has it today, and saves it on', async () => {
    getEffectiveRouting.mockResolvedValue({
      ...EFFECTIVE,
      tasks: {
        ...EFFECTIVE.tasks,
        forgeDrafting: task({
          label: 'Forge drafting',
          entry: {
            mode: 'custom',
            chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
            thenGlobal: true,
          },
        }),
      },
    });
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    const writing = within(group('writing'));
    expect(
      writing.getByRole('switch', { name: 'Then the Priority list for Writing' })
    ).toBeChecked();
    fireEvent.change(writing.getByLabelText('Add a provider'), { target: { value: 'foundry' } });
    expect(writing.getByTestId('group-plan')).toHaveTextContent(
      'Forge drafting: Microsoft Foundry. Then the Priority list.'
    );
    fireEvent.click(writing.getByRole('button', { name: 'Save the order for Writing' }));
    await waitFor(() => expect(saveAiRouting).toHaveBeenCalledTimes(1));
    expect(saveAiRouting.mock.calls[0][0].tasks.forgeDrafting.thenGlobal).toBe(true);

    // Switched off by hand, the line says what the task would lose.
    fireEvent.click(writing.getByRole('switch', { name: 'Then the Priority list for Writing' }));
  });

  it('starts it off for a group where no task has the list behind it', async () => {
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    expect(
      within(group('writing')).getByRole('switch', { name: 'Then the Priority list for Writing' })
    ).not.toBeChecked();
  });

  it('a single task is saved as before, with no note of a group', async () => {
    renderTab();
    await screen.findByRole('heading', { level: 3, name: /^Writing/ });
    fireEvent.click(document.getElementById('mode-forgeDrafting-global'));
    fireEvent.click(screen.getByRole('button', { name: 'Save Forge drafting' }));
    await waitFor(() => expect(saveAiRouting).toHaveBeenCalledTimes(1));
    expect(saveAiRouting.mock.calls[0][0]).not.toHaveProperty('change');
    expect(saveAiRouting.mock.calls[0][0].tasks).not.toHaveProperty('forgeDrafting');
  });
});
