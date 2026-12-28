import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import QueuePage from './QueuePage';

const postJSON = vi.fn();
const getJSON = vi.fn();
const logAdminAction = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: (...args) => getJSON(...args),
}));

vi.mock('@/lib/auditLog', () => ({
  logAdminAction: (...args) => logAdminAction(...args),
}));

describe('QueuePage', () => {
  beforeEach(() => {
    postJSON.mockReset();
    getJSON.mockReset();
    logAdminAction.mockReset();
  });

  it('renders queue totals from the backend snapshot', async () => {
    postJSON.mockResolvedValue({
      success: true,
      totalCount: 2,
      items: [
        {
          id: 'content-1',
          Title: 'First queued item',
          contentStatus: 'ingested',
          cloudProvider: 'AWS',
          summary: 'Summary one',
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Review queue' })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('getQueueSnapshot', {
        statusFilter: 'needs_review',
        contentTypeFilter: 'all',
        kindFilter: 'all',
        ideaOriginFilter: 'all',
        itemLimit: 100,
      })
    );

    expect(screen.getByText('Showing 1 of 2 items.')).toBeInTheDocument();
    expect(screen.getByText('First queued item')).toBeInTheDocument();
  });

  it('approves a queue item into the publish stage with the normalized publish target', async () => {
    postJSON.mockImplementation(async (endpoint) => {
      if (endpoint === 'getQueueSnapshot') {
        return {
          success: true,
          totalCount: 1,
          items: [
            {
              id: 'content-2',
              Title: 'Azure review item',
              contentStatus: 'inspected',
              cloudProvider: 'Azure',
              type: 'blog',
              publishTarget: 'blog',
              summary: 'Ready for publish',
            },
          ],
        };
      }

      if (endpoint === 'transitionContentStatus') {
        return { success: true };
      }

      throw new Error(`Unexpected endpoint ${endpoint}`);
    });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue?status=needs_review']}>
        <QueuePage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Azure review item')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Send to Publish/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('transitionContentStatus', {
        contentId: 'content-2',
        newStatus: 'approved',
        publishTarget: 'blog',
        markLive: false,
        reviewNotes: 'Approved in queue for blog publish stage',
      })
    );

    // The server writes the audit row for a transition; the client no longer
    // doubles it (ADR 0033 §1).
    expect(logAdminAction).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(screen.queryByText('Azure review item')).not.toBeInTheDocument();
    });
  });

  it('queues a forge-from-url job from the paste box and reports the job id', async () => {
    postJSON.mockImplementation(async (endpoint) => {
      if (endpoint === 'getQueueSnapshot') return { success: true, totalCount: 0, items: [] };
      if (endpoint === 'enqueueJob') return { ok: true, jobId: 'job-77' };
      return {};
    });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/paste an article to forge/i);
    fireEvent.change(input, { target: { value: 'https://learn.microsoft.com/azure/aks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Forge' }));

    // The exact payload key matters: the job's worker reads payload.url. The
    // classification rides along (ADR 0033 §4): a pasted URL is an imported
    // source, and what it becomes defaults to an article.
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('enqueueJob', {
        type: 'forge-from-url',
        payload: {
          url: 'https://learn.microsoft.com/azure/aks',
          kind: 'article',
          ideaOrigin: 'imported-source',
        },
      })
    );
    expect(await screen.findByText(/Forge queued \(job job-77\)/)).toBeInTheDocument();
    expect(input.value).toBe('');
  });

  it('points repository drafts at the Drafts page instead of importing them here', async () => {
    postJSON.mockResolvedValue({ success: true, totalCount: 0, items: [] });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    const link = await screen.findByRole('link', { name: 'Open Drafts' });
    expect(link).toHaveAttribute('href', '/admin/drafts');
    // What the Drafts page is for is one press away, behind the card's
    // question mark, not a paragraph on the card (#1951).
    const says = /Articles are written or uploaded from a markdown file/;
    expect(screen.queryByText(says)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About Drafts' }));
    expect(screen.getByRole('group', { name: 'About Drafts' }).textContent).toMatch(says);
    expect(
      screen.queryByRole('button', { name: 'Import drafts from the repository' })
    ).not.toBeInTheDocument();
    // The retired straight-to-review import is never called from the queue.
    const endpoints = [...postJSON.mock.calls, ...getJSON.mock.calls].map(([endpoint]) => endpoint);
    expect(endpoints.some((endpoint) => String(endpoint).includes('import-repo'))).toBe(false);
  });

  it('keeps the warning about rejected items on the page while the Rejected filter is on', async () => {
    postJSON.mockResolvedValue({ success: true, totalCount: 0, items: [] });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    await screen.findByRole('link', { name: 'Open Drafts' });
    expect(screen.queryByText('What you reject is deleted after about eight days.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    // A warning is not an explanation: it is on the page, beside Delete
    // Rejected Now, and not behind a question mark.
    expect(
      await screen.findByText('What you reject is deleted after about eight days.')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A day after you reject something it moves to the bin, and a week later/)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete rejected now' })).toBeInTheDocument();
  });

  it('says beside Delete Rejected Now to switch to Rejected first, until that filter is on', async () => {
    // The button works only on the Rejected filter. On any other it was
    // switched off with nothing to say why (#2064).
    postJSON.mockResolvedValue({ success: true, totalCount: 2, items: [] });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    await screen.findByRole('link', { name: 'Open Drafts' });
    const hint = 'Set the status to Rejected first.';
    const button = screen.getByRole('button', { name: 'Delete rejected now' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription(hint);
    expect(screen.getByText(hint)).toBeVisible();
    // A press on the switched-off button opens no confirm step.
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    await screen.findByText('What you reject is deleted after about eight days.');
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete rejected now' })).not.toHaveAttribute(
        'aria-disabled'
      )
    );
  });

  it('says nothing is rejected, under Delete Rejected Now, when the Rejected list comes back empty', async () => {
    postJSON.mockResolvedValue({ success: true, totalCount: 0, items: [] });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    await screen.findByRole('link', { name: 'Open Drafts' });
    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    const line = await screen.findByText('Nothing is rejected, so there is nothing to delete.');
    const button = screen.getByRole('button', { name: 'Delete rejected now' });
    expect(button).toHaveAttribute('aria-describedby', line.id);
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits for the Rejected list to load before saying nothing is rejected', async () => {
    // The count on screen is the last filter's until the new list arrives.
    // Without the Page's loading state the line would show at once, over a
    // list that may be about to arrive with items in it.
    const line = 'Nothing is rejected, so there is nothing to delete.';
    let answerRejected;
    postJSON.mockImplementation((endpoint, body) => {
      if (endpoint === 'getQueueSnapshot' && body?.statusFilter === 'rejected') {
        return new Promise((resolve) => {
          answerRejected = resolve;
        });
      }
      return Promise.resolve({ success: true, totalCount: 0, items: [] });
    });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    await screen.findByRole('link', { name: 'Open Drafts' });
    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    // The filter is on (its warning box is drawn) and the list is on its way.
    await screen.findByText('What you reject is deleted after about eight days.');
    await waitFor(() => expect(answerRejected).toBeTypeOf('function'));
    expect(screen.queryByText(line)).not.toBeInTheDocument();

    answerRejected({ success: true, totalCount: 0, items: [] });
    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it('rejects a non-http paste without calling the backend', async () => {
    postJSON.mockImplementation(async (endpoint) => {
      if (endpoint === 'getQueueSnapshot') return { success: true, totalCount: 0, items: [] };
      return {};
    });

    render(
      <MemoryRouter initialEntries={['/admin/review-queue']}>
        <QueuePage />
      </MemoryRouter>
    );

    const input = await screen.findByPlaceholderText(/paste an article to forge/i);
    fireEvent.change(input, { target: { value: 'not-a-url' } });
    fireEvent.click(screen.getByRole('button', { name: 'Forge' }));

    expect(await screen.findByText(/valid http\(s\) article URL/i)).toBeInTheDocument();
    expect(postJSON).not.toHaveBeenCalledWith('enqueueJob', expect.anything());
  });
});
