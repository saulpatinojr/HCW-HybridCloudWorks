/**
 * The caption's AI buttons on Compose (ADR 0052): under Cloud AI the caption
 * comes back at once with platform names (never account ids) and the AI's
 * label; under Agentic AI the button queues one job, shows that it waits for
 * the computer, lists the worker's drafts with their label, and "Run on
 * cloud once" asks the cloud for this caption only. An older server without
 * Agentic AI keeps the cloud button.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
const publer = vi.hoisted(() => ({ listSocialPosts: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => api);
vi.mock('./publerApi', () => publer);
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: CaptionAiControls } = await import('./CaptionAiControls.jsx');

const CONTENT = { id: 'c1', Title: 'Example page', Summary: 'A summary' };
const ACCOUNTS = [
  { id: 'acc-1', provider: 'LinkedIn' },
  { id: 'acc-2', provider: 'linkedin' },
  { id: 'acc-3', provider: 'x' },
];
const ACCOUNT_IDS = ['acc-1', 'acc-2', 'acc-3'];

function serve({ engine = 'cloud', statusError = null, jobs = [], drafts = [] } = {}) {
  api.getJSON.mockImplementation(async (route) => {
    if (route === 'cms/agentic/status') {
      if (statusError) throw statusError;
      return { engineReadable: true, engines: { socialCaption: engine } };
    }
    if (route === 'cms/agentic/jobs') return { jobs };
    throw new Error(`unexpected ${route}`);
  });
  publer.listSocialPosts.mockResolvedValue(drafts);
}

function renderControls(onCaption = vi.fn()) {
  render(
    <CaptionAiControls
      content={CONTENT}
      accountIds={ACCOUNT_IDS}
      accounts={ACCOUNTS}
      onCaption={onCaption}
    />
  );
  return onCaption;
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  publer.listSocialPosts.mockReset();
  toast.mockReset();
});
afterEach(cleanup);

describe('CaptionAiControls under Cloud AI', () => {
  it('sends platform names, not account ids, and passes on the AI label', async () => {
    serve({ engine: 'cloud' });
    api.postJSON.mockResolvedValue({
      caption: 'Hello',
      aiEngine: { id: 'cloud', label: 'Cloud AI (Foundry)' },
    });
    const onCaption = renderControls();
    fireEvent.click(await screen.findByRole('button', { name: /AI Caption/ }));
    await waitFor(() => expect(onCaption).toHaveBeenCalledWith('Hello', 'Cloud AI (Foundry)'));
    const [[route, body]] = api.postJSON.mock.calls;
    expect(route).toBe('generateSocialCaption');
    expect(body.platforms).toEqual(['linkedin', 'x']);
    expect(body).not.toHaveProperty('engineOverride');
  });

  it('keeps the cloud button against a server without Agentic AI', async () => {
    serve({ statusError: Object.assign(new Error('HTTP 404'), { status: 404 }) });
    renderControls();
    expect(await screen.findByRole('button', { name: /AI Caption/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Queue for Agentic AI/ })).toBeNull();
  });

  it('switches to the queue when the server says Agentic AI is chosen', async () => {
    serve({ statusError: new Error('HTTP 500') });
    api.postJSON.mockRejectedValue(
      Object.assign(new Error('agentic-engine-selected — queue it'), { status: 409 })
    );
    renderControls();
    fireEvent.click(await screen.findByRole('button', { name: /AI Caption/ }));
    expect(await screen.findByRole('button', { name: /Queue for Agentic AI/ })).toBeInTheDocument();
  });
});

describe('CaptionAiControls under Agentic AI', () => {
  it('queues one job however often it is pressed, then shows that it waits for the computer', async () => {
    serve({ engine: 'agentic' });
    let finish;
    api.postJSON.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderControls();
    const queue = await screen.findByRole('button', { name: /Queue for Agentic AI/ });
    fireEvent.click(queue);
    fireEvent.click(queue);
    expect(api.postJSON).toHaveBeenCalledTimes(1);
    expect(api.postJSON).toHaveBeenCalledWith('cms/agentic/jobs', {
      task: 'socialCaption',
      contentId: 'c1',
      platforms: ['linkedin', 'x'],
      accountIds: ACCOUNT_IDS,
    });

    serve({
      engine: 'agentic',
      jobs: [
        {
          id: 'j1',
          task: 'socialCaption',
          contentId: 'c1',
          status: 'queued',
          createdAt: '2026-12-21T00:00:00Z',
        },
      ],
    });
    finish({ job: { id: 'j1', status: 'queued' } });
    expect(await screen.findByTestId('caption-job')).toHaveTextContent(
      'Queued, waits for your computer.'
    );
    expect(screen.getByRole('button', { name: /Queue for Agentic AI/ })).toBeDisabled();
  });

  it('lists the worker drafts for this page with their label, and fills the caption from one', async () => {
    serve({
      engine: 'agentic',
      drafts: [
        {
          id: 'd1',
          contentId: 'c1',
          source: 'agentic',
          caption: 'From the computer',
          aiEngine: { id: 'agentic', label: 'Agentic AI (local)' },
        },
        { id: 'd2', contentId: 'c2', source: 'agentic', caption: 'Another page' },
        { id: 'd3', contentId: 'c1', caption: 'Auto-poster draft' },
      ],
    });
    const onCaption = renderControls();
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    expect(screen.queryByText('Another page')).toBeNull();
    expect(screen.queryByText('Auto-poster draft')).toBeNull();
    expect(screen.getByText('Agentic AI (local)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use this caption' }));
    expect(onCaption).toHaveBeenCalledWith('From the computer', 'Agentic AI (local)');
  });

  it('runs on the cloud once with the override, without changing the engine', async () => {
    serve({ engine: 'agentic' });
    api.postJSON.mockResolvedValue({
      caption: 'Cloud text',
      aiEngine: { id: 'cloud', label: 'Cloud AI (Foundry)' },
    });
    const onCaption = renderControls();
    fireEvent.click(await screen.findByRole('button', { name: /Run on cloud once/ }));
    await waitFor(() => expect(onCaption).toHaveBeenCalledWith('Cloud text', 'Cloud AI (Foundry)'));
    expect(api.postJSON.mock.calls[0][1]).toMatchObject({ engineOverride: 'cloud' });
    expect(api.sendJSON).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Queue for Agentic AI/ })).toBeInTheDocument();
  });

  it('says so when the job is already queued', async () => {
    serve({ engine: 'agentic' });
    api.postJSON.mockRejectedValue(
      Object.assign(new Error('already-queued — waiting'), { status: 409 })
    );
    renderControls();
    fireEvent.click(await screen.findByRole('button', { name: /Queue for Agentic AI/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Already queued' }))
    );
  });
});
