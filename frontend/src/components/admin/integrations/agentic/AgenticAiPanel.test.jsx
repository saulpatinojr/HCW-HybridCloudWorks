/**
 * The Agentic AI box on its Services card (ADR 0052): an older server is
 * named and nothing is offered; the engine picker and the worker token are
 * super admin only; the token is shown once, kept in no browser storage and
 * dropped when hidden; a second press while a request is out sends nothing;
 * and a queued job can be cancelled.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRoleProvider } from '@/hooks/useAdminRole';

const api = vi.hoisted(() => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => api);
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: AgenticAiPanel } = await import('./AgenticAiPanel.jsx');

const FAKE_TOKEN = 'example-worker-token-not-real';

const STATUS = {
  workers: [
    {
      workerId: 'worker-1',
      lastSeenAt: new Date().toISOString(),
      model: 'example-model',
      workerVersion: '0.1.0',
    },
  ],
  tokens: [
    { workerId: 'worker-1', createdAt: '2026-12-01T00:00:00Z', expiresAt: '2027-05-30T00:00:00Z' },
  ],
  queue: { depth: 1, oldestQueuedAt: new Date().toISOString() },
  lastJob: null,
  engines: { socialCaption: 'cloud' },
  engineReadable: true,
  queueableTasks: [{ id: 'socialCaption', label: 'Social captions' }],
};

const JOBS = [
  {
    id: 'job-1',
    task: 'socialCaption',
    status: 'queued',
    contentId: 'c1',
    createdAt: '2026-12-21T00:00:00Z',
  },
];

function routeGet({ status = STATUS, jobs = JOBS } = {}) {
  api.getJSON.mockImplementation(async (route) => {
    if (route === 'cms/agentic/status') return status;
    if (route === 'cms/agentic/jobs') return { jobs };
    throw new Error(`unexpected ${route}`);
  });
}

function renderAs(role) {
  return render(
    <AdminRoleProvider value={role}>
      <AgenticAiPanel />
    </AdminRoleProvider>
  );
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  toast.mockReset();
  routeGet();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe('AgenticAiPanel', () => {
  it('says the server is not updated yet when the status route is missing, and offers nothing', async () => {
    api.getJSON.mockRejectedValue(Object.assign(new Error('HTTP 404'), { status: 404 }));
    renderAs('super_admin');
    expect(await screen.findByText(/has not been updated for Agentic AI yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make a token' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Agentic AI' })).toBeNull();
  });

  it('shows the status and the queue', async () => {
    renderAs('editor');
    expect(await screen.findByTestId('agentic-status')).toHaveTextContent('example-model');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('gates the engine picker and the token buttons below super admin', async () => {
    renderAs('editor');
    const agentic = await screen.findByRole('button', { name: /^Agentic AI/ });
    expect(agentic).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(agentic);
    expect(screen.getByRole('button', { name: /^Make a token/ })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(api.sendJSON).not.toHaveBeenCalled();
  });

  it('lets a super admin switch a task to Agentic AI and shows the engine the server read back', async () => {
    // The server stores the choice, so the read again after the save says it too.
    api.sendJSON.mockImplementation(async () => {
      routeGet({ status: { ...STATUS, engines: { socialCaption: 'agentic' } } });
      return { engines: { socialCaption: 'agentic' } };
    });
    renderAs('super_admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Agentic AI' }));
    await waitFor(() =>
      expect(api.sendJSON).toHaveBeenCalledWith('cms/agentic/engine', 'PUT', {
        task: 'socialCaption',
        engine: 'agentic',
      })
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Agentic AI' })).toHaveAttribute(
        'aria-pressed',
        'true'
      )
    );
  });

  it('shows a new token once, keeps it in no browser storage, and drops it when hidden', async () => {
    let finish;
    api.postJSON.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderAs('super_admin');
    const name = await screen.findByLabelText(/Worker name/);
    fireEvent.change(name, { target: { value: 'worker-2' } });
    const make = screen.getByRole('button', { name: 'Make a token' });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(api.postJSON).toHaveBeenCalledTimes(1);
    expect(api.postJSON).toHaveBeenCalledWith('cms/agentic/workers/worker-2/token', {});

    finish({ token: FAKE_TOKEN, workerId: 'worker-2', oldTokenStopped: true });
    expect(await screen.findByTestId('agentic-token')).toHaveTextContent(FAKE_TOKEN);
    expect(screen.queryByRole('alert')).toBeNull();
    const stored = [
      ...Object.values({ ...localStorage }),
      ...Object.values({ ...sessionStorage }),
    ].join(' ');
    expect(stored).not.toContain(FAKE_TOKEN);

    fireEvent.click(screen.getByRole('button', { name: 'I have stored it, hide the token' }));
    expect(screen.queryByTestId('agentic-token')).toBeNull();
    expect(document.body.textContent).not.toContain(FAKE_TOKEN);
  });

  it('warns when the old token could not be stopped yet', async () => {
    api.postJSON.mockResolvedValue({
      token: FAKE_TOKEN,
      workerId: 'worker-1',
      replaced: true,
      oldTokenStopped: false,
    });
    renderAs('super_admin');
    fireEvent.click(await screen.findByRole('button', { name: 'Replace' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replace token' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/still works/);
    expect(screen.getByTestId('agentic-token')).toHaveTextContent(FAKE_TOKEN);
  });

  it('cancels a queued job through its route', async () => {
    api.postJSON.mockResolvedValue({ job: { ...JOBS[0], status: 'cancelled' } });
    renderAs('editor');
    const list = await screen.findByRole('button', { name: 'Cancel' });
    fireEvent.click(list);
    await waitFor(() =>
      expect(api.postJSON).toHaveBeenCalledWith('cms/agentic/jobs/job-1/cancel', {})
    );
    expect(within(document.body).queryByText(/Nothing was changed/)).toBeNull();
  });
});
