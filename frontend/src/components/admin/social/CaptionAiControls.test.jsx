/**
 * The caption's AI buttons on Compose (ADR 0052): under Cloud AI the caption
 * comes back at once with platform names (never account ids) and the AI's
 * label; under Agentic AI the button queues one job, shows that it waits for
 * the computer, lists the worker's drafts with their label, and "Run on
 * cloud once" asks the cloud for this caption only. An older server without
 * Agentic AI keeps the cloud button. Drafts are listed whatever the engine
 * and can be dismissed; a finished job keeps being read until its draft
 * shows, for a few reads at most; polling pauses while the tab is hidden.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
const publer = vi.hoisted(() => ({ listSocialPosts: vi.fn(), deleteSocialPostDoc: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => api);
vi.mock('./publerApi', () => publer);
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: CaptionAiControls } = await import('./CaptionAiControls.jsx');
const { useCaptionEngine, POLL_MS } = await import('./useCaptionEngine.js');

/** Compose's part: the engine read once, handed to the controls. */
function Harness(props) {
  const { engine, learnAgentic } = useCaptionEngine();
  return <CaptionAiControls {...props} engine={engine} learnAgentic={learnAgentic} />;
}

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
    <Harness content={CONTENT} accountIds={ACCOUNT_IDS} accounts={ACCOUNTS} onCaption={onCaption} />
  );
  return onCaption;
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  publer.listSocialPosts.mockReset();
  publer.deleteSocialPostDoc.mockReset();
  toast.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setHidden(false);
});

function setHidden(hidden) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

const jobsReads = () => api.getJSON.mock.calls.filter(([route]) => route === 'cms/agentic/jobs');

const DRAFT = {
  id: 'd1',
  contentId: 'c1',
  source: 'agentic',
  caption: 'From the computer',
  aiEngine: { id: 'agentic', label: 'Agentic AI (local)', jobId: 'j1' },
};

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

  it('lists the worker drafts under Cloud AI too, without reading the job queue', async () => {
    serve({ engine: 'cloud', drafts: [DRAFT] });
    const onCaption = renderControls();
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    expect(jobsReads()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Use this caption' }));
    expect(onCaption).toHaveBeenCalledWith('From the computer', 'Agentic AI (local)', 'd1');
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
    expect(onCaption).toHaveBeenCalledWith('From the computer', 'Agentic AI (local)', 'd1');
  });

  it('dismisses a draft through the social-post route and reads the drafts again', async () => {
    serve({ engine: 'agentic', drafts: [DRAFT] });
    publer.deleteSocialPostDoc.mockImplementation(async () => {
      publer.listSocialPosts.mockResolvedValue([]);
      return { success: true };
    });
    renderControls();
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(publer.deleteSocialPostDoc).toHaveBeenCalledWith('d1'));
    await waitFor(() => expect(screen.queryByText('From the computer')).toBeNull());
    expect(publer.deleteSocialPostDoc).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal in plain words, not the server code', async () => {
    serve({ engine: 'agentic' });
    api.postJSON.mockRejectedValue(
      Object.assign(new Error('task-not-queueable — Only a queueable AI task.'), { status: 400 })
    );
    renderControls();
    fireEvent.click(await screen.findByRole('button', { name: /Queue for Agentic AI/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'This task cannot run on Agentic AI.' })
      )
    );
  });

  it('keeps reading a finished job until its draft shows, then stops', async () => {
    vi.useFakeTimers();
    const done = {
      id: 'j1',
      task: 'socialCaption',
      contentId: 'c1',
      status: 'succeeded',
      createdAt: '2026-12-21T00:00:00Z',
    };
    // The jobs read saw the job finish; the drafts read ran just before the draft was written.
    serve({ engine: 'agentic', jobs: [done], drafts: [] });
    renderControls();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(jobsReads()).toHaveLength(1);
    publer.listSocialPosts.mockResolvedValue([DRAFT]);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(jobsReads()).toHaveLength(2);
    expect(screen.getByText('From the computer')).toBeInTheDocument();
    for (let i = 0; i < 3; i += 1) await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(jobsReads()).toHaveLength(2);
  });

  it('stops waiting for a draft that never comes after a few reads', async () => {
    vi.useFakeTimers();
    const done = {
      id: 'j1',
      task: 'socialCaption',
      contentId: 'c1',
      status: 'succeeded',
      createdAt: '2026-12-21T00:00:00Z',
    };
    serve({ engine: 'agentic', jobs: [done], drafts: [] });
    renderControls();
    await act(() => vi.advanceTimersByTimeAsync(0));
    // One poll at a time, so each read's answer is on screen before the next.
    for (let i = 0; i < 10; i += 1) await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    // The first read and DRAFT_WAIT_READS - 1 more: four reads saw no draft.
    expect(jobsReads()).toHaveLength(4);
  });

  it('pauses polling while the tab is hidden and reads once when it is shown', async () => {
    vi.useFakeTimers();
    const queued = {
      id: 'j1',
      task: 'socialCaption',
      contentId: 'c1',
      status: 'queued',
      createdAt: '2026-12-21T00:00:00Z',
    };
    serve({ engine: 'agentic', jobs: [queued] });
    renderControls();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(jobsReads()).toHaveLength(1);
    act(() => setHidden(true));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 4));
    expect(jobsReads()).toHaveLength(1);
    act(() => setHidden(false));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(jobsReads()).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS));
    expect(jobsReads()).toHaveLength(3);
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
