import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import DashboardPage from './DashboardPage';

const postJSON = vi.fn();
const getJSON = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: (...args) => getJSON(...args),
}));

const SNAPSHOT = {
  success: true,
  stats: {
    blog: { needsReview: 3, inProgress: 4, published: 5, total: 12 },
    framework: { needsReview: 1, inProgress: 2, published: 3, total: 6 },
    architecture: { needsReview: 2, inProgress: 1, published: 4, total: 7 },
    coder_corner: { needsReview: 0, inProgress: 1, published: 2, total: 3 },
    rejected: 9,
  },
  readyToPublish: 2,
};

/** The Decision Center's read (functions/src/lib/decision-center.js). */
const DECISIONS = {
  success: true,
  items: [
    {
      id: 'content:content-1',
      category: 'queues',
      kind: 'blog',
      title: 'Queued article',
      stage: 'review',
      status: 'ingested',
      waitingSince: null,
      priority: 'normal',
      href: '/admin/review-queue/content-1?source=content',
      source: { collection: 'content', id: 'content-1', Live: false },
      detail: 'Azure',
    },
  ],
  counts: { all: 1, frameworks: 0, queues: 1, pipelines: 0, governance: 0, other: 0 },
  sources: [
    { id: 'workflow-alerts', label: 'Open workflow alerts', category: 'governance' },
    { id: 'unresolved-secrets', label: 'Settings', category: 'governance' },
  ],
  errors: [],
};

const answer = (route) => Promise.resolve(route === 'getDecisionCenter' ? DECISIONS : SNAPSHOT);

/** Where the router is, printed, so a test can tell a click that navigated from one that did not. */
function LocationProbe() {
  const { pathname, search } = useLocation();
  return <p data-testid="location">{`${pathname}${search}`}</p>;
}

/**
 * Render the dashboard inside a router at /admin, as the admin shell does,
 * with the role AdminAuthGuard provides there (AP-F4) — the owner's, unless a
 * test asks for a lower one — and the router's location beside it.
 */
function renderDashboard(role = 'super_admin') {
  return render(
    <AdminRoleProvider value={role}>
      <MemoryRouter initialEntries={['/admin']}>
        <DashboardPage />
        <LocationProbe />
      </MemoryRouter>
    </AdminRoleProvider>
  );
}

/** One place's link: "To review: 6". */
const place = (name) => screen.getByRole('link', { name });

/** The router's location as the probe prints it. */
const currentLocation = () => screen.getByTestId('location').textContent;

beforeEach(() => {
  postJSON.mockReset();
  postJSON.mockImplementation(answer);
  getJSON.mockReset();
  getJSON.mockResolvedValue({ items: [] });
});

describe('Home', () => {
  it('opens with how many things wait and how long the oldest has', async () => {
    const waiting = (id, waitingSince) => ({ ...DECISIONS.items[0], id, title: id, waitingSince });
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000 - 60000).toISOString();
    postJSON.mockImplementation((route) =>
      Promise.resolve(
        route === 'getDecisionCenter'
          ? {
              ...DECISIONS,
              items: [waiting('One', new Date().toISOString()), waiting('Two', twoDaysAgo)],
              counts: { all: 2, queues: 2 },
            }
          : SNAPSHOT
      )
    );
    renderDashboard();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Two things are waiting for you' })
    ).toBeInTheDocument();
    expect(screen.getByText('The oldest came in 2 days ago.')).toBeInTheDocument();
    expect(document.title).toBe('Home · Admin');
  });

  it('says you are all caught up only when the read says nothing waits', async () => {
    postJSON.mockImplementation((route) =>
      Promise.resolve(
        route === 'getDecisionCenter' ? { ...DECISIONS, items: [], counts: { all: 0 } } : SNAPSHOT
      )
    );
    renderDashboard();
    expect(screen.queryByText(/all caught up/)).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'You’re all caught up' })
    ).toBeInTheDocument();
  });

  it('never says all caught up over a source that could not be read', async () => {
    const sources = [{ id: 'reminders', label: 'Reminders', category: 'other', error: 'Down.' }];
    postJSON.mockImplementation((route) =>
      Promise.resolve(
        route === 'getDecisionCenter'
          ? { ...DECISIONS, items: [], counts: { all: 0 }, sources }
          : SNAPSHOT
      )
    );
    renderDashboard();
    expect(await screen.findByText(/something may be waiting/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByText(/all caught up/)).not.toBeInTheDocument();
  });

  it('puts what waits first, then where everything is, then the site today', async () => {
    renderDashboard();
    await screen.findByText('Queued article');
    await screen.findByRole('link', { name: 'To review: 6' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Waiting for you',
      'Where everything is',
      'The site today',
    ]);
    expect(screen.getByRole('link', { name: 'Review: Queued article' })).toHaveAttribute(
      'href',
      '/admin/review-queue/content-1?source=content'
    );
  });

  it('counts each place once and opens the list it counts', async () => {
    renderDashboard();
    await screen.findByRole('link', { name: 'To review: 6' });
    for (const [name, href] of [
      ['To review: 6', '/admin/review-queue?status=needs_review'],
      ['In the Editor: 8', '/admin/editor'],
      ['Ready to publish: 2', '/admin/publish'],
      ['Live: 14', '/admin/live-pages'],
      ['Rejected: 9', '/admin/review-queue?status=rejected'],
    ]) {
      expect(place(name), name).toHaveAttribute('href', href);
    }
    expect(place('See every article')).toHaveAttribute('href', '/admin/editor');
    expect(
      screen.getByText(/What you reject is deleted after about eight days/)
    ).toBeInTheDocument();
  });

  it('says nothing about deleting when nothing is rejected', async () => {
    postJSON.mockImplementation((route) =>
      Promise.resolve(
        route === 'getDecisionCenter'
          ? DECISIONS
          : { ...SNAPSHOT, stats: { ...SNAPSHOT.stats, rejected: 0 } }
      )
    );
    renderDashboard();
    await screen.findByRole('link', { name: 'Rejected: 0' });
    expect(screen.queryByText(/What you reject/)).not.toBeInTheDocument();
  });

  it('says what each kind’s number is and opens the list its note counts', async () => {
    renderDashboard();
    await screen.findByRole('link', { name: 'To review: 6' });
    const kinds = within(screen.getByRole('list', { name: 'By kind' }));
    expect(kinds.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Blogs 12, 3 to review',
      'Architecture 7, 2 to review',
      'Frameworks 6, 1 to review',
      'Coder Corner 3',
    ]);
    expect(kinds.getByRole('link', { name: '3 to review in Blogs' })).toHaveAttribute(
      'href',
      '/admin/review-queue?contentType=blog&status=needs_review'
    );
    expect(kinds.getByRole('link', { name: '1 to review in Frameworks' })).toHaveAttribute(
      'href',
      '/admin/frameworks?status=needs_review'
    );
  });

  it('shows a viewer the counts as words, not as links that would refuse them (AP-F4)', async () => {
    renderDashboard('viewer');
    const places = await screen.findByRole('region', { name: 'Where everything is' });
    expect(within(places).getByText('To review')).toBeInTheDocument();
    expect(within(places).queryAllByRole('link')).toHaveLength(0);
  });

  it('does not offer an editor a link to Publish, which the menu does not offer either', async () => {
    renderDashboard('editor');
    await screen.findByRole('link', { name: 'To review: 6' });
    expect(screen.queryByRole('link', { name: /^Ready to publish/ })).not.toBeInTheDocument();
    expect(screen.getByText('Ready to publish')).toBeInTheDocument();
  });

  it('explains every menu group in a card a button opens, and not on the page', async () => {
    renderDashboard();
    await screen.findByText('Queued article');
    expect(screen.queryByText('Amplify')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What each page is for' }));
    const explore = within(await screen.findByRole('dialog', { name: 'What each page is for' }));
    for (const label of [
      'Pipeline',
      'Enhanced',
      'Creative',
      'Amplify',
      'Spotlight',
      'AI',
      'Platform',
    ]) {
      expect(explore.getByText(label)).toBeInTheDocument();
    }
    expect(explore.getByRole('link', { name: /Ambassador/ })).toHaveAttribute(
      'href',
      '/admin/ambassador'
    );
  });

  it('closes that card when a page is chosen from it, and keeps it on a Ctrl-click', async () => {
    renderDashboard();
    await screen.findByText('Queued article');
    fireEvent.click(screen.getByRole('button', { name: 'What each page is for' }));
    const explore = await screen.findByRole('dialog', { name: 'What each page is for' });
    fireEvent.click(within(explore).getByRole('link', { name: /Ambassador/ }), { ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'What each page is for' })).toBeInTheDocument();
    fireEvent.click(within(explore).getByRole('link', { name: /Ambassador/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(currentLocation()).toBe('/admin/ambassador');
  });

  it('cuts that card to the signed-in role and gates counting again for a viewer (AP-F4)', async () => {
    renderDashboard('viewer');
    const recount = await screen.findByRole('button', { name: /Count again/ });
    expect(recount).toHaveAttribute('aria-disabled', 'true');
    expect(recount).toHaveAccessibleDescription('Recounting needs the editor role.');
    postJSON.mockClear();
    fireEvent.click(recount);
    expect(postJSON).not.toHaveBeenCalledWith('recalculateDashboardStats', {});

    fireEvent.click(screen.getByRole('button', { name: 'What each page is for' }));
    const explore = within(await screen.findByRole('dialog', { name: 'What each page is for' }));
    // Health is the one page after Home a viewer can open, so Platform is
    // the one card; a group with nothing in it is not drawn.
    expect(explore.getByText('Platform')).toBeInTheDocument();
    expect(explore.getByRole('link', { name: /Health/ })).toHaveAttribute('href', '/admin/health');
    for (const label of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight']) {
      expect(explore.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it('gates Add new content for a viewer, whose click stays on Home (AP-F4)', async () => {
    renderDashboard('viewer');
    const add = await screen.findByRole('button', { name: 'Add new content' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveAccessibleDescription('Adding content needs the editor role.');
    fireEvent.click(add);
    expect(currentLocation()).toBe('/admin');
  });

  it('opens the New content page for an editor', async () => {
    renderDashboard('editor');
    fireEvent.click(await screen.findByRole('button', { name: 'Add new content' }));
    expect(currentLocation()).toBe('/admin/new-content');
  });

  it('counts again through the backend and re-reads the snapshot', async () => {
    renderDashboard();
    const recount = await screen.findByRole('button', { name: /Count again/ });
    postJSON.mockClear();
    fireEvent.click(recount);
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('recalculateDashboardStats', {}));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('getAdminDashboardSnapshot', {}));
  });
});

describe('Home when the counts cannot be read (AP-F5, #929)', () => {
  const down = (message) => (route) =>
    route === 'getAdminDashboardSnapshot' ? Promise.reject(new Error(message)) : answer(route);

  it('says so with a way to try again, and still shows what waits', async () => {
    postJSON.mockImplementation(down('503 from the API'));
    renderDashboard();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your articles could not be counted');
    expect(alert).toHaveTextContent('503 from the API');
    expect(screen.queryByRole('list', { name: 'By kind' })).not.toBeInTheDocument();
    expect(await screen.findByText('Queued article')).toBeInTheDocument();

    postJSON.mockImplementation(answer);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('link', { name: 'To review: 6' })).toBeInTheDocument();
  });

  it('keeps the last counts and says they are from before when a later read fails', async () => {
    renderDashboard();
    const recount = await screen.findByRole('button', { name: /Count again/ });
    postJSON.mockImplementation(down('timed out'));
    fireEvent.click(recount);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('timed out');
    expect(alert).toHaveTextContent('These counts are from before.');
    expect(screen.getByRole('link', { name: 'To review: 6' })).toBeInTheDocument();
  });

  it('shows no count of what waits when that read fails', async () => {
    postJSON.mockImplementation((route) =>
      route === 'getDecisionCenter' ? Promise.reject(new Error('no answer')) : answer(route)
    );
    renderDashboard();
    expect(await screen.findByText('The decisions waiting could not be read')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(screen.getByText('The alerts could not be read just now.')).toBeInTheDocument();
    expect(screen.queryByText('Everything is working.')).not.toBeInTheDocument();
  });
});

describe('The site today', () => {
  const today = async () => within(await screen.findByRole('region', { name: 'The site today' }));

  it('says everything is working, what goes live next, and your role', async () => {
    const start = new Date(Date.now() + 5 * 86400000).toISOString();
    getJSON.mockResolvedValue({
      items: [
        { status: 'published', title: 'Out already', start },
        { status: 'scheduled', title: 'Later one', start: '2999-01-01T00:00:00.000Z' },
        { status: 'scheduled', title: 'Landing zones without the jargon', start },
      ],
    });
    renderDashboard();
    const box = await today();
    expect(await box.findByText('Everything is working.')).toBeInTheDocument();
    expect(
      await box.findByRole('link', { name: 'Landing zones without the jargon' })
    ).toHaveAttribute('href', '/admin/calendar');
    expect(box.queryByText(/Out already|Later one/)).not.toBeInTheDocument();
    expect(box.getByText('Your role: Super admin.')).toBeInTheDocument();
    // Found by name: the owner's Dashboard also reads the Cert tracker's deadlines (#2436).
    const calendarRead = getJSON.mock.calls
      .map(([route]) => route)
      .find((r) => r.startsWith('cms/calendar'));
    expect(calendarRead).toMatch(/^cms\/calendar\?from=.*&kinds=content$/);
  });

  it('points at the alerts when one is open', async () => {
    const alert = { ...DECISIONS.items[0], id: 'a', kind: 'alert', category: 'governance' };
    postJSON.mockImplementation((route) =>
      Promise.resolve(route === 'getDecisionCenter' ? { ...DECISIONS, items: [alert] } : SNAPSHOT)
    );
    renderDashboard();
    const box = await today();
    expect(await box.findByText('One thing needs a look.')).toBeInTheDocument();
    expect(box.getByRole('link', { name: 'See every check' })).toHaveAttribute(
      'href',
      '/admin/health?tab=alerts'
    );
  });

  it('never says everything is working when an alert source is missing', async () => {
    postJSON.mockImplementation((route) =>
      Promise.resolve(route === 'getDecisionCenter' ? { ...DECISIONS, sources: [] } : SNAPSHOT)
    );
    renderDashboard();
    const box = await today();
    expect(await box.findByText('Not every alert could be read just now.')).toBeInTheDocument();
  });

  it('does not read the calendar for a viewer', async () => {
    renderDashboard('viewer');
    const box = await today();
    await box.findByText('Everything is working.');
    expect(getJSON).not.toHaveBeenCalled();
  });
});

describe('The Cert tracker box (#2436)', () => {
  const DEADLINES = {
    ok: true,
    today: '2026-03-01',
    deadlines: [
      {
        recordId: 'cert_tracker_1',
        name: 'Example Cloud Associate',
        kind: 'examDate',
        label: 'Exam',
        date: '2026-03-04',
        daysLeft: 3,
        voucherId: null,
      },
    ],
    total: 1,
    insideWarning: 1,
    portalChecksDue: 1,
  };

  it('shows the owner the next deadlines and the portal checks line', async () => {
    getJSON.mockImplementation((route) =>
      Promise.resolve(route === 'cms/cert-tracker/deadlines' ? DEADLINES : { items: [] })
    );
    renderDashboard('super_admin');
    const box = within(await screen.findByRole('region', { name: 'Certification deadlines' }));
    expect(box.getByRole('link', { name: /Exam · Example Cloud Associate/ })).toHaveAttribute(
      'href',
      '/admin/cert-tracker?tracker=cert_tracker_1'
    );
    expect(box.getByRole('link', { name: 'Portal checks due: 1' })).toBeInTheDocument();
  });

  it("is not shown to an editor, and the editor's Dashboard never asks for it", async () => {
    renderDashboard('editor');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: 'Certification deadlines' })).toBeNull();
    expect(getJSON.mock.calls.some(([route]) => route === 'cms/cert-tracker/deadlines')).toBe(
      false
    );
  });

  it('leaves the Dashboard usable when the server does not have the route yet', async () => {
    getJSON.mockImplementation((route) =>
      route === 'cms/cert-tracker/deadlines'
        ? Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }))
        : Promise.resolve({ items: [] })
    );
    renderDashboard('super_admin');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    await waitFor(() =>
      expect(getJSON.mock.calls.some(([route]) => route === 'cms/cert-tracker/deadlines')).toBe(
        true
      )
    );
    expect(screen.queryByRole('region', { name: 'Certification deadlines' })).toBeNull();
  });
});
