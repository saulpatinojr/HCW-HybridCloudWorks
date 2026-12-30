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
const { forgetTaskModels, readTaskModels, taskModelOf, taskModelWords } =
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
    ['forgeAssist', 'first', 'Answers now: Claude, claude-sonnet-5-6 (the first choice).'],
    [
      'draftWriter',
      'locked',
      'Answers now: Claude, claude-sonnet-5-6 (the only provider for this, by a lock).',
    ],
    [
      'socialCaption',
      'backup',
      'Answers now: Microsoft Foundry, gpt-5-mini (the backup, because the first choice cannot answer right now).',
    ],
    ['telegram', 'first', 'Answers now: Claude, its default model (the first choice).'],
    ['inspector', 'first', 'Answers now: Microsoft Foundry, its default model (the first choice).'],
    [
      'podcastVoice',
      'locked',
      'Answers now: ElevenLabs, eleven_v3 (the only provider for this, by a lock).',
    ],
    // Held to two providers: not "the only one", and Claude is its first.
    ['documentNotes', 'first', 'Answers now: Claude, claude-haiku-5-5 (the first choice).'],
    ['critique', 'none', 'No AI provider can answer this right now.'],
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
  it('shows the line with a link to the Tasks tab', async () => {
    render(<ModelIndicator task="forgeAssist" />);
    await waitFor(() => expect(line('forgeAssist')).toBeInTheDocument());
    expect(line('forgeAssist')).toHaveTextContent(
      'Answers now: Claude, claude-sonnet-5-6 (the first choice). Change'
    );
    expect(line('forgeAssist')).toHaveAttribute('data-standing', 'first');
    expect(screen.getByRole('link', { name: 'Change' })).toHaveAttribute(
      'href',
      '/admin/ai-engine?tab=routing'
    );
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
