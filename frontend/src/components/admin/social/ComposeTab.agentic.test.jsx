/**
 * Compose and Agentic AI (ADR 0052): the caption engine is read once, not
 * again on every page pick; a worker draft is listed even while captions
 * are on Cloud AI (where the Dashboard's "Ready to schedule" link lands);
 * and once a post written from a draft is scheduled, the draft is removed
 * so it stops showing as ready.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
const publer = vi.hoisted(() => ({
  deleteSocialPostDoc: vi.fn(),
  describePublerEnvelope: vi.fn(() => 'refused'),
  isPublerReady: (status) => status === 'ready',
  listSocialPosts: vi.fn(),
  publerPollJob: vi.fn(),
  publerScheduleBulk: vi.fn(),
  saveSocialPost: vi.fn(),
}));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => api);
vi.mock('./publerApi', () => publer);
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('./usePublerAccounts', () => ({
  default: () => ({
    accounts: [{ id: 'acc-1', provider: 'linkedin', name: 'Example account' }],
    status: 'ready',
    error: '',
    reason: '',
  }),
}));
vi.mock('./useRecentContent', () => ({
  default: () => ({
    items: [
      { id: 'c1', Title: 'First page' },
      { id: 'c2', Title: 'Second page' },
    ],
    loading: false,
    error: '',
  }),
}));

const { default: ComposeTab } = await import('./ComposeTab.jsx');

const DRAFT = {
  id: 'd1',
  contentId: 'c1',
  source: 'agentic',
  caption: 'From the computer',
  aiEngine: { id: 'agentic', label: 'Agentic AI (local)', jobId: 'j1' },
};

function serve(engine) {
  api.getJSON.mockImplementation(async (route) => {
    if (route === 'cms/agentic/status') {
      return { engineReadable: true, engines: { socialCaption: engine } };
    }
    if (route === 'cms/agentic/jobs') return { jobs: [] };
    throw new Error(`unexpected ${route}`);
  });
}

const statusReads = () =>
  api.getJSON.mock.calls.filter(([route]) => route === 'cms/agentic/status');

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  [
    publer.deleteSocialPostDoc,
    publer.listSocialPosts,
    publer.publerPollJob,
    publer.publerScheduleBulk,
    publer.saveSocialPost,
  ].forEach((fn) => fn.mockReset());
  toast.mockReset();
  publer.listSocialPosts.mockResolvedValue([DRAFT]);
  publer.publerScheduleBulk.mockResolvedValue({ ok: true, data: {} });
  publer.saveSocialPost.mockResolvedValue({ success: true });
  publer.deleteSocialPostDoc.mockResolvedValue({ success: true });
});
afterEach(cleanup);

describe('ComposeTab with Agentic AI drafts', () => {
  it('reads the caption engine once, however often another page is picked', async () => {
    serve('agentic');
    render(<ComposeTab contentId="c1" />);
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Second page/ }));
    fireEvent.click(screen.getByRole('button', { name: /First page/ }));
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Queue for Agentic AI/ })).toBeInTheDocument();
    expect(statusReads()).toHaveLength(1);
  });

  it('lists the draft under Cloud AI, and removes it once its post is scheduled', async () => {
    serve('cloud');
    render(<ComposeTab contentId="c1" />);
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI Caption/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use this caption' }));
    expect(screen.getByLabelText(/Write your caption/)).toHaveValue('From the computer');
    fireEvent.click(screen.getByRole('button', { name: /Example account/ }));
    publer.listSocialPosts.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: /Post Now/ }));

    await waitFor(() => expect(publer.saveSocialPost).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(publer.deleteSocialPostDoc).toHaveBeenCalledWith('d1'));
    await waitFor(() => expect(screen.queryByText('From the computer')).toBeNull());
  });

  it('removes no draft when the caption was not taken from one', async () => {
    serve('cloud');
    render(<ComposeTab contentId="c1" />);
    expect(await screen.findByText('From the computer')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Write your caption/), {
      target: { value: 'Typed by hand' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Example account/ }));
    fireEvent.click(screen.getByRole('button', { name: /Post Now/ }));
    await waitFor(() => expect(publer.saveSocialPost).toHaveBeenCalledTimes(1));
    expect(publer.deleteSocialPostDoc).not.toHaveBeenCalled();
  });

  it('says the draft is still listed when it could not be removed, after the post went out', async () => {
    serve('cloud');
    publer.deleteSocialPostDoc.mockRejectedValue(new Error('HTTP 500'));
    render(<ComposeTab contentId="c1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Use this caption' }));
    fireEvent.click(screen.getByRole('button', { name: /Example account/ }));
    fireEvent.click(screen.getByRole('button', { name: /Post Now/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The Agentic AI draft is still listed' })
      )
    );
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Published via Publer!' }));
  });
});
