/**
 * The model indicator: the server's own answer in one line, one request
 * however many indicators a page has, and nothing at all when there is no
 * answer to show.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...a) => getJSON(...a) }));

const { default: ModelIndicator } = await import('./ModelIndicator.jsx');
const { forgetTaskModels, knownTaskModels, readTaskModels, taskModelOf, taskModelWords } =
  await import('./taskModel.js');

const step = (provider, model, over = {}) => ({
  provider,
  model,
  modalityModel: model,
  selection: 'custom',
  ...over,
});

const EFFECTIVE = {
  success: true,
  priority: [{ provider: 'anthropic' }, { provider: 'foundry' }],
  tasks: {
    forgeAssist: {
      label: 'Forge Studio assist',
      only: null,
      entry: {
        mode: 'custom',
        chain: [
          { provider: 'anthropic', model: 'claude-sonnet-5-6' },
          { provider: 'foundry', model: 'gpt-5-mini' },
        ],
        thenGlobal: false,
      },
      chain: [step('anthropic', 'claude-sonnet-5-6'), step('foundry', 'gpt-5-mini')],
    },
    draftWriter: {
      label: 'Draft writer',
      only: ['anthropic'],
      entry: {
        mode: 'custom',
        chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
        thenGlobal: false,
      },
      chain: [step('anthropic', 'claude-sonnet-5-6')],
    },
    // Claude holds no key today: the backup answers.
    socialCaption: {
      label: 'Social captions',
      only: null,
      entry: {
        mode: 'custom',
        chain: [
          { provider: 'anthropic', model: 'claude-haiku-5-5' },
          { provider: 'foundry', model: 'gpt-5-mini' },
        ],
        thenGlobal: false,
      },
      chain: [step('foundry', 'gpt-5-mini')],
    },
    // Follows the Priority list, with the provider's own default model.
    telegram: {
      label: 'Telegram assistant',
      only: null,
      entry: { mode: 'global' },
      chain: [step('anthropic', null, { modalityModel: 'x', selection: 'global' })],
    },
    // The owner ticked Claude off for this task, so Foundry is its first choice.
    inspector: {
      label: 'Content Inspector',
      only: null,
      entry: { mode: 'global', exclude: ['anthropic'] },
      chain: [step('foundry', null, { selection: 'global' })],
    },
    podcastVoice: {
      label: 'Podcast voice',
      only: ['elevenlabs'],
      media: true,
      entry: { mode: 'recommended' },
      recommended: { provider: 'elevenlabs', model: 'eleven_v3' },
      chain: [step('elevenlabs', null, { modalityModel: 'eleven_v3', selection: 'recommended' })],
    },
    documentNotes: {
      label: 'Document notes',
      only: ['anthropic', 'foundry'],
      entry: { mode: 'custom', chain: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }] },
      chain: [step('anthropic', 'claude-haiku-5-5')],
    },
    critique: { label: 'Inspector critique', only: null, entry: { mode: 'global' }, chain: [] },
    pageOcr: { label: 'Page OCR', planned: true, chain: [] },
  },
};

beforeEach(() => {
  forgetTaskModels();
  getJSON.mockReset().mockResolvedValue(EFFECTIVE);
});

const line = (task) => screen.queryByTestId(`model-indicator-${task}`);

describe('what it says', () => {
  it.each([
    [
      'forgeAssist',
      'first',
      'Forge Studio assist: Claude, claude-sonnet-5-6 answers now (the first choice).',
    ],
    [
      'draftWriter',
      'locked',
      'Draft writer: Claude, claude-sonnet-5-6 answers now (the only provider for this, by a lock).',
    ],
    [
      'socialCaption',
      'backup',
      'Social captions: Microsoft Foundry, gpt-5-mini answers now (the backup, because the first choice cannot answer right now).',
    ],
    [
      'telegram',
      'first',
      'Telegram assistant: Claude, its default model answers now (the first choice).',
    ],
    [
      'inspector',
      'first',
      'Content Inspector: Microsoft Foundry, its default model answers now (the first choice).',
    ],
    [
      'podcastVoice',
      'locked',
      'Podcast voice: ElevenLabs, eleven_v3 answers now (the only provider for this, by a lock).',
    ],
    // Held to two providers: not "the only one", and Claude is its first.
    [
      'documentNotes',
      'first',
      'Document notes: Claude, claude-haiku-5-5 answers now (the first choice).',
    ],
    ['critique', 'none', 'Inspector critique: no AI provider can answer this right now.'],
  ])('%s: %s', (task, standing, words) => {
    const found = taskModelOf(EFFECTIVE, task);
    expect(found.standing).toBe(standing);
    expect(taskModelWords(found)).toBe(words);
  });

  it('has nothing to say for a task that is not connected, not in the answer, or with no answer at all', () => {
    expect(taskModelOf(EFFECTIVE, 'pageOcr')).toBeNull();
    expect(taskModelOf(EFFECTIVE, 'aTaskThisServerDoesNotHave')).toBeNull();
    expect(taskModelOf(EFFECTIVE, 'constructor')).toBeNull();
    expect(taskModelOf(null, 'forgeAssist')).toBeNull();
    expect(taskModelOf({ tasks: 'no' }, 'forgeAssist')).toBeNull();
    expect(taskModelWords(null)).toBe('');
  });
});

describe('ModelIndicator', () => {
  it('shows the line, named for its task, with a link to the Tasks tab that is named for the task too', async () => {
    render(<ModelIndicator task="forgeAssist" />);
    await waitFor(() => expect(line('forgeAssist')).toBeInTheDocument());
    expect(line('forgeAssist')).toHaveTextContent(
      'Forge Studio assist: Claude, claude-sonnet-5-6 answers now (the first choice). Change'
    );
    expect(line('forgeAssist')).toHaveAttribute('data-standing', 'first');
    const link = screen.getByRole('link', { name: 'Change who answers Forge Studio assist' });
    expect(link).toHaveAttribute('href', '/admin/ai-engine?tab=routing');
  });

  it('names each link for its own task, so two on a page are told apart', async () => {
    render(
      <>
        <ModelIndicator task="draftWriter" />
        <ModelIndicator task="telegram" />
      </>
    );
    await waitFor(() => expect(line('telegram')).toBeInTheDocument());
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
      'Change who answers Draft writer',
      'Change who answers Telegram assistant',
    ]);
  });

  it('uses the router’s link under the router, so the page is not loaded again', async () => {
    const { MemoryRouter } = await import('react-router');
    const { fireEvent } = await import('@testing-library/react');
    render(
      <MemoryRouter initialEntries={['/admin/drafts']}>
        <ModelIndicator task="forgeAssist" />
      </MemoryRouter>
    );
    await waitFor(() => expect(line('forgeAssist')).toBeInTheDocument());
    const link = screen.getByRole('link', { name: 'Change who answers Forge Studio assist' });
    expect(link).toHaveAttribute('href', '/admin/ai-engine?tab=routing');
    // A router link handles the press itself; a plain link would leave it to the browser.
    expect(fireEvent.click(link)).toBe(false);
  });

  it('holds one line’s height while the first read is out, and draws later lines at once', async () => {
    let answer;
    getJSON.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { container } = render(<ModelIndicator task="forgeAssist" />);
    // Waiting: an empty line of the same height, hidden from a screen reader.
    expect(container.firstChild).toHaveClass('min-h-6');
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.firstChild).toBeEmptyDOMElement();
    expect(knownTaskModels().known).toBe(false);
    await act(async () => {
      answer(EFFECTIVE);
      await readTaskModels();
    });
    expect(line('forgeAssist')).toHaveClass('min-h-6');
    // The read has answered: the next line is there on its first render.
    expect(knownTaskModels().known).toBe(true);
    render(<ModelIndicator task="draftWriter" />);
    expect(line('draftWriter')).toBeInTheDocument();
  });

  it('sends one request for a page with several indicators, and none on a later render', async () => {
    const page = (
      <>
        <ModelIndicator task="forgeAssist" />
        <ModelIndicator task="draftWriter" />
        <ModelIndicator task="socialCaption" />
      </>
    );
    const { rerender } = render(page);
    await waitFor(() => expect(line('socialCaption')).toBeInTheDocument());
    rerender(page);
    rerender(page);
    render(<ModelIndicator task="telegram" />);
    await waitFor(() => expect(line('telegram')).toBeInTheDocument());
    expect(getJSON).toHaveBeenCalledTimes(1);
    expect(getJSON).toHaveBeenCalledWith('cms/ai-routing/effective');
  });

  it('asks again after a minute, and not before', async () => {
    await readTaskModels(1_000);
    await readTaskModels(60_999);
    expect(getJSON).toHaveBeenCalledTimes(1);
    await readTaskModels(61_000);
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  // An older server, a reader below the editor role, a server that is down,
  // an answer of another shape: the feature is left exactly as it was.
  it.each([
    [
      'the route is not there (404)',
      () => Promise.reject(Object.assign(new Error('not found'), { status: 404 })),
    ],
    [
      'the reader may not see it (403)',
      () => Promise.reject(Object.assign(new Error('forbidden'), { status: 403 })),
    ],
    [
      'the server failed (500)',
      () => Promise.reject(Object.assign(new Error('failed'), { status: 500 })),
    ],
    ['the answer has no tasks', () => Promise.resolve({ success: true })],
    ['the answer is empty', () => Promise.resolve(undefined)],
    [
      'the request throws at once',
      () => {
        throw new Error('no network');
      },
    ],
  ])('draws nothing when %s, and does not ask again on the next render', async (_name, answer) => {
    getJSON.mockImplementation(answer);
    const { container, rerender } = render(<ModelIndicator task="forgeAssist" />);
    await act(async () => {
      await readTaskModels();
    });
    rerender(<ModelIndicator task="forgeAssist" />);
    render(<ModelIndicator task="draftWriter" />);
    await act(async () => {
      await readTaskModels();
    });
    expect(container).toBeEmptyDOMElement();
    expect(line('draftWriter')).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it('draws nothing for a task the answer does not have', async () => {
    const { container } = render(<ModelIndicator task="aTaskThisServerDoesNotHave" />);
    await act(async () => {
      await readTaskModels();
    });
    expect(container).toBeEmptyDOMElement();
  });
});
