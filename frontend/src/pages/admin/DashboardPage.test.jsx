import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminRoleProvider } from '@/hooks/useAdminRole';
import { toneClasses } from '@/lib/status';
import DashboardPage, { PIPELINE_STAGES, kpiTotal } from './DashboardPage';

const postJSON = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady: true }),
}));

vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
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
  sources: [],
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

/** The router's location as the probe prints it. */
const currentLocation = () => screen.getByTestId('location').textContent;

/** Each drawn stage's label, read from its accessible name, in the order drawn. */
const drawnStages = () =>
  within(screen.getByTestId('pipeline'))
    .getAllByTestId('pipeline-stage')
    .map((stage) => stage.getAttribute('aria-label').split(':')[0]);

describe('DashboardPage', () => {
  beforeEach(() => {
    postJSON.mockReset();
    postJSON.mockImplementation(answer);
  });

  it('renders backend snapshot totals and the decisions waiting', async () => {
    renderDashboard();
    expect(await screen.findByText('6 items waiting for you')).toBeInTheDocument();
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('getAdminDashboardSnapshot', {}));
    expect(screen.getAllByText('Blogs').length).toBeGreaterThan(0);
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getAllByText('12').length).toBeGreaterThan(0);
    expect(screen.getAllByText('9').length).toBeGreaterThan(0);
    expect(await screen.findByText('Queued article')).toBeInTheDocument();
    // 14 pieces live across the four published buckets.
    expect(screen.getByRole('link', { name: '14 pieces live' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '8 in editor' })).toBeInTheDocument();
  });

  it('links every number in the header to the list it counts', async () => {
    renderDashboard();
    // Fails if a header count goes back to plain text, or points somewhere
    // that does not list what it counts.
    expect(await screen.findByRole('link', { name: '6 items waiting for you' })).toHaveAttribute(
      'href',
      '/admin/review-queue?status=needs_review'
    );
    expect(screen.getByRole('link', { name: '14 pieces live' })).toHaveAttribute(
      'href',
      '/admin/live-pages'
    );
    expect(screen.getByRole('link', { name: '8 in editor' })).toHaveAttribute(
      'href',
      '/admin/editor'
    );
    expect(screen.getByRole('link', { name: '9 rejected' })).toHaveAttribute(
      'href',
      '/admin/review-queue?status=rejected'
    );
  });

  it('shows the Decision Center where the newest-five list was, each item opening at its stage', async () => {
    renderDashboard();
    const row = (await screen.findByText('Queued article')).closest('a');
    expect(postJSON).toHaveBeenCalledWith('getDecisionCenter', {});
    expect(row).toHaveAttribute('href', '/admin/review-queue/content-1?source=content');
    expect(within(row).getByText('Blog · Review · Azure')).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Decisions by area' });
    expect(within(tabs).getAllByRole('tab')).toHaveLength(6);
  });

  it('opens each pipeline stage at its own page, the Review Queue on the view its count is', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    for (const stage of PIPELINE_STAGES) {
      const link = screen.getByRole('link', { name: new RegExp(`^${stage.label}: `) });
      expect(link, stage.id).toHaveAttribute('href', stage.to);
    }
    // The Review Queue opens on its default view, needs_review, which is the
    // needsReview counter the badge shows (in_review included since #1014).
    expect(PIPELINE_STAGES.find((s) => s.id === 'review').to).toBe('/admin/review-queue');
  });

  it('shows ONE pipeline graphic, with six stages from New Content to Live Pages (ADR 0033)', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    expect(PIPELINE_STAGES.map((s) => s.label)).toEqual([
      'New Content',
      'Drafts',
      'Review Queue',
      'Editor',
      'Publish',
      'Live Pages',
    ]);
    // The quick-action row that duplicated the pipeline is gone: the Review
    // Queue is linked once in the pipeline and once in the Explore card, and
    // nowhere describes itself as "Triage incoming".
    expect(screen.queryByText('Triage incoming')).not.toBeInTheDocument();
    expect(screen.queryByText('Polish drafts')).not.toBeInTheDocument();
    // The Card renders no data-slot attribute, so the old
    // `closest('[data-slot="card"], div')` only ever found the nearest div
    // and could not fail. The graphic is the ordered list under the section
    // heading, one item per stage, in order.
    expect(screen.getByRole('heading', { name: 'The pipeline' })).toBeInTheDocument();
    const pipeline = screen.getByTestId('pipeline');
    expect(pipeline.tagName).toBe('OL');
    const stages = within(pipeline).getAllByTestId('pipeline-stage');
    expect(stages.map((stage) => stage.getAttribute('aria-label').split(':')[0])).toEqual(
      PIPELINE_STAGES.map((s) => s.label)
    );
    const review = screen.getByRole('link', { name: /^Review Queue: .*6 items$/ });
    expect(within(review).getByText('6')).toBeInTheDocument();
    const live = screen.getByRole('link', { name: /^Live Pages: .*14 items$/ });
    expect(live).toHaveAttribute('href', '/admin/live-pages');
  });

  it('shows the Publish stage its count: ready to publish and not live', async () => {
    // Fails if the stage loses its countKey, or the count is read from a
    // stats bucket rather than the snapshot's readyToPublish.
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    const publish = screen.getByRole('link', { name: /^Publish: .*2 items$/ });
    expect(publish).toHaveAttribute('href', '/admin/publish');
    expect(within(publish).getByText('2')).toBeInTheDocument();
  });

  it('lets every stage description wrap to two lines rather than cutting it to one', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    const descriptions = screen.getAllByTestId('pipeline-stage-description');
    expect(descriptions).toHaveLength(6);
    for (const description of descriptions) {
      expect(description).toHaveClass('line-clamp-2');
      expect(description).not.toHaveClass('truncate');
    }
  });

  it('says what each type tile counts and opens the list its note counts', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    // The known mismatch: the Blogs tile showed the total across every stage
    // and opened the queue on its needs-review default without saying so.
    const blogs = screen.getByRole('link', { name: /^Blogs: 12 across every stage, 3 waiting/ });
    expect(blogs).toHaveAttribute(
      'href',
      '/admin/review-queue?contentType=blog&status=needs_review'
    );
    expect(within(blogs).getByText('12')).toBeInTheDocument();
    expect(within(blogs).getByText('3 to review')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /^Architecture: 7 across every stage, 2 waiting/ })
    ).toHaveAttribute('href', '/admin/review-queue?contentType=architecture&status=needs_review');
    expect(
      screen.getByRole('link', { name: /^Frameworks: 6 across every stage, 1 waiting/ })
    ).toHaveAttribute('href', '/admin/frameworks?status=needs_review');
    expect(
      screen.getByRole('link', { name: /^Coder Corner: 3 across every stage, 0 waiting/ })
    ).toHaveAttribute('href', '/admin/coder-corner?status=needs_review');
    const rejected = screen.getByRole('link', { name: /^Rejected: 9\./ });
    expect(rejected).toHaveAttribute('href', '/admin/review-queue?status=rejected');
    expect(within(rejected).getByText('Auto-deletes in 24h')).toBeInTheDocument();
    // One tile shape: five tiles, each with its note line, filled or held.
    const tiles = screen.getAllByTestId('stat-tile');
    expect(tiles).toHaveLength(5);
    for (const tile of tiles) expect(within(tile).getAllByTestId('stat-tile-note')).toHaveLength(1);
  });

  it('draws the Rejected tile in red while something is rejected', async () => {
    renderDashboard();
    const rejected = await screen.findByRole('link', { name: /^Rejected: 9\./ });
    expect(rejected.querySelector('svg')).toHaveClass(toneClasses('bad').text);
    expect(within(rejected).getByText('Auto-deletes in 24h')).toHaveClass(toneClasses('bad').text);
  });

  it('draws the Rejected tile in grey when nothing is rejected', async () => {
    const nothingRejected = { ...SNAPSHOT, stats: { ...SNAPSHOT.stats, rejected: 0 } };
    postJSON.mockImplementation((route) =>
      Promise.resolve(route === 'getDecisionCenter' ? DECISIONS : nothingRejected)
    );
    renderDashboard();
    const rejected = await screen.findByRole('link', { name: /^Rejected: 0\./ });
    const icon = rejected.querySelector('svg');
    expect(icon).toHaveClass(toneClasses('neutral').text);
    expect(icon).not.toHaveClass(toneClasses('bad').text);
    // With nothing to delete there is no warning under the figure.
    expect(within(rejected).queryByText('Auto-deletes in 24h')).not.toBeInTheDocument();
    expect(rejected.innerHTML).not.toContain(toneClasses('bad').text);
  });

  it('explains every menu group in a card the Explore button opens, and not on the page', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    // Off the page until asked for: it is a first-visit aid.
    expect(screen.queryByText('Explore ContentForge')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    const explore = await screen.findByRole('dialog', { name: 'Explore ContentForge' });
    for (const label of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight', 'Platform']) {
      expect(within(explore).getByText(label)).toBeInTheDocument();
    }
    expect(within(explore).getByRole('link', { name: /Ambassador/ })).toHaveAttribute(
      'href',
      '/admin/ambassador'
    );
  });

  it('closes the Explore card when a Page is chosen from it, and goes there', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    const explore = await screen.findByRole('dialog', { name: 'Explore ContentForge' });
    fireEvent.click(within(explore).getByRole('link', { name: /Ambassador/ }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Explore ContentForge' })).not.toBeInTheDocument()
    );
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/ambassador');
  });

  it('keeps the Explore card open on a Ctrl-click, which opens the Page in a new browser tab', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    const explore = await screen.findByRole('dialog', { name: 'Explore ContentForge' });
    fireEvent.click(within(explore).getByRole('link', { name: /Ambassador/ }), { ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Explore ContentForge' })).toBeInTheDocument();
  });

  it('keeps each section’s hint off the page, in the info card beside its heading', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    for (const [section, hint] of [
      ['The pipeline', /Every piece of content moves left to right/],
      ['Content by type', /Each type's total across every stage/],
    ]) {
      expect(screen.queryByText(hint)).not.toBeInTheDocument();
      const button = screen.getByRole('button', { name: `About ${section}` });
      fireEvent.click(button);
      expect(screen.getByText(hint)).toBeInTheDocument();
      fireEvent.click(button);
      expect(screen.queryByText(hint)).not.toBeInTheDocument();
    }
  });

  it('cuts the Explore card to the signed-in role and gates Recount for a viewer (AP-F4)', async () => {
    renderDashboard('viewer');
    await screen.findByText('6 items waiting for you');
    // recalculateDashboardStats is an editor write: the button says so and
    // does nothing, rather than answering with a 403.
    const recount = screen.getByRole('button', { name: /Recount/ });
    expect(recount).toHaveAttribute('aria-disabled', 'true');
    expect(recount).toHaveAccessibleDescription('Recounting needs the editor role.');
    postJSON.mockClear();
    fireEvent.click(recount);
    expect(postJSON).not.toHaveBeenCalledWith('recalculateDashboardStats', {});

    fireEvent.click(screen.getByRole('button', { name: 'Explore' }));
    const explore = within(await screen.findByRole('dialog', { name: 'Explore ContentForge' }));
    // Health is the one page after Home a viewer can open, so Platform is
    // the one card; a group with nothing in it is not drawn.
    expect(explore.getByText('Platform')).toBeInTheDocument();
    expect(explore.getByRole('link', { name: /Health/ })).toHaveAttribute('href', '/admin/health');
    for (const label of ['Pipeline', 'Enhanced', 'Creative', 'Amplify', 'Spotlight']) {
      expect(explore.queryByText(label)).not.toBeInTheDocument();
    }
    expect(explore.queryByRole('link', { name: /Publish/ })).not.toBeInTheDocument();
  });

  it('gates New Content for a viewer, whose click stays on the dashboard (AP-F4)', async () => {
    renderDashboard('viewer');
    await screen.findByText('6 items waiting for you');
    const newContent = screen.getByRole('button', { name: /New Content/ });
    expect(newContent).toHaveAttribute('aria-disabled', 'true');
    expect(newContent).toHaveAccessibleDescription('Creating content needs the editor role.');
    fireEvent.click(newContent);
    expect(currentLocation()).toBe('/admin');
  });

  it('opens the New Content page from New Content for an editor', async () => {
    renderDashboard('editor');
    await screen.findByText('6 items waiting for you');
    const newContent = screen.getByRole('button', { name: /New Content/ });
    expect(newContent).not.toHaveAttribute('aria-disabled');
    fireEvent.click(newContent);
    expect(currentLocation()).toBe('/admin/new-content');
  });

  it('draws no pipeline for a viewer, who can open none of its stages (AP-F4)', async () => {
    renderDashboard('viewer');
    await screen.findByText('6 items waiting for you');
    expect(screen.queryByTestId('pipeline-card')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The pipeline' })).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('pipeline-stage')).toHaveLength(0);
  });

  it('draws every stage for a publisher, with a connector between each pair', async () => {
    renderDashboard('publisher');
    await screen.findByText('6 items waiting for you');
    expect(drawnStages()).toEqual(PIPELINE_STAGES.map((s) => s.label));
    expect(screen.getAllByTestId('pipeline-connector')).toHaveLength(PIPELINE_STAGES.length - 1);
  });

  it('draws every stage card in the same grey: the number and name tell them apart', async () => {
    renderDashboard('publisher');
    await screen.findByText('6 items waiting for you');
    const looks = new Set(screen.getAllByTestId('pipeline-stage').map((card) => card.className));
    expect(looks.size).toBe(1);
    const [look] = looks;
    expect(look).toContain('border-border');
    expect(look).toContain('bg-card');
    for (const stage of PIPELINE_STAGES) expect(stage).not.toHaveProperty('color');
  });

  it('numbers an editor’s stages from the ones drawn, with no connector after the last', async () => {
    renderDashboard('editor');
    await screen.findByText('6 items waiting for you');
    // Publish is the publisher's page, so it is the one stage an editor loses.
    expect(drawnStages()).toEqual([
      'New Content',
      'Drafts',
      'Review Queue',
      'Editor',
      'Live Pages',
    ]);
    expect(screen.getAllByTestId('pipeline-connector')).toHaveLength(4);
    const live = screen.getByRole('link', { name: /^Live Pages: / });
    expect(within(live).getByText('5')).toBeInTheDocument();
    expect(live.closest('li').querySelector('[data-testid="pipeline-connector"]')).toBeNull();
  });

  it('keeps a viewer on the dashboard when a header count is clicked, and says why (AP-F4)', async () => {
    renderDashboard('viewer');
    await screen.findByText('6 items waiting for you');
    const queue = screen.getByRole('link', { name: '6 items waiting for you' });
    expect(queue).toHaveAttribute('aria-disabled', 'true');
    expect(queue).toHaveAccessibleDescription('Opening the review queue needs the editor role.');
    fireEvent.click(queue);
    expect(currentLocation()).toBe('/admin');
    for (const name of ['14 pieces live', '8 in editor', '9 rejected']) {
      const link = screen.getByRole('link', { name });
      expect(link, name).toHaveAttribute('aria-disabled', 'true');
      expect(link, name).toHaveAccessibleDescription('Opening these lists needs the editor role.');
      fireEvent.click(link);
      expect(currentLocation(), name).toBe('/admin');
    }
    // The line carries the reason once, not once per link.
    expect(screen.getAllByText('Opening these lists needs the editor role.')).toHaveLength(1);
  });

  it('opens the list a header count names for an editor', async () => {
    renderDashboard('editor');
    await screen.findByText('6 items waiting for you');
    expect(screen.queryByText(/needs the editor role/)).not.toBeInTheDocument();
    const live = screen.getByRole('link', { name: '14 pieces live' });
    expect(live).not.toHaveAttribute('aria-disabled');
    fireEvent.click(live);
    expect(currentLocation()).toBe('/admin/live-pages');
  });

  it('recounts through the backend and re-reads the snapshot', async () => {
    renderDashboard();
    await screen.findByText('6 items waiting for you');
    postJSON.mockClear();
    postJSON.mockImplementation(answer);
    screen.getByRole('button', { name: /Recount/ }).click();
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('recalculateDashboardStats', {}));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith('getAdminDashboardSnapshot', {}));
  });
});

describe('DashboardPage when the snapshot read fails (AP-F5, #929)', () => {
  beforeEach(() => {
    postJSON.mockReset();
  });

  it('shows an error state with a way to try again, never "all caught up"', async () => {
    postJSON.mockImplementation((route) =>
      route === 'getAdminDashboardSnapshot'
        ? Promise.reject(new Error('503 from the API'))
        : answer(route)
    );
    renderDashboard();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The dashboard could not be loaded');
    expect(alert).toHaveTextContent('503 from the API');
    expect(screen.queryByText(/all caught up/)).not.toBeInTheDocument();
    expect(screen.queryByText(/pieces live/)).not.toBeInTheDocument();

    // Try again re-reads; with the backend back the dashboard renders.
    postJSON.mockImplementation(answer);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('6 items waiting for you')).toBeInTheDocument();
  });

  it('keeps the last numbers and marks them stale when a later read fails', async () => {
    postJSON.mockImplementation(answer);
    renderDashboard();
    expect(await screen.findByText('6 items waiting for you')).toBeInTheDocument();

    // Recount: the recalculation succeeds and the re-read fails.
    postJSON.mockImplementation((route) =>
      route === 'getAdminDashboardSnapshot' ? Promise.reject(new Error('timed out')) : answer(route)
    );
    fireEvent.click(screen.getByRole('button', { name: /recount/i }));

    expect(await screen.findByText('Numbers may be stale')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('timed out');
    expect(screen.getByText('6 items waiting for you')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument();
  });
});

/**
 * The strip at the top: four cards, each a Pipeline stage's count with a ring
 * showing it as a share of every piece in the four stages.
 */
describe('the dashboard’s four-card strip', () => {
  beforeEach(() => {
    postJSON.mockReset();
    postJSON.mockImplementation(answer);
  });

  it('shows each stage’s count out of every piece counted once, and opens the stage’s page', async () => {
    renderDashboard();
    const strip = within(await screen.findByRole('region', { name: 'Pipeline totals' }));
    // SNAPSHOT: 6 to review, 8 in progress, 14 published: 28 pieces. The 2
    // ready to publish are among the 8 in progress, so they are not added again.
    const expected = [
      ['To Review: 6 of 28 pieces', '/admin/review-queue'],
      ['In Editing: 8 of 28 pieces', '/admin/editor'],
      ['To Publish: 2 of 28 pieces', '/admin/publish'],
      ['Now Live: 14 of 28 pieces', '/admin/live-pages'],
    ];
    for (const [name, href] of expected) {
      expect(strip.getByRole('link', { name })).toHaveAttribute('href', href);
    }
    expect(strip.getAllByTestId('kpi-card')).toHaveLength(4);
    expect(
      strip.getAllByTestId('kpi-ring').map((ring) => ring.getAttribute('data-fraction'))
    ).toEqual(['0.21', '0.29', '0.07', '0.50']);
  });

  it('does not count a piece that is ready to publish twice', () => {
    // One approved piece: it is in progress AND ready to publish. One piece, not two.
    expect(kpiTotal({ queue: 0, editor: 1, publish: 1, live: 0 })).toBe(1);
    expect(kpiTotal({ queue: 6, editor: 8, publish: 2, live: 14 })).toBe(28);
  });

  it('lays the cards out as one equal-height row of four', async () => {
    renderDashboard();
    const strip = await screen.findByRole('region', { name: 'Pipeline totals' });
    const grid = strip.firstElementChild;
    expect(grid.className).toContain('auto-rows-fr');
    expect(grid.className).toContain('lg:grid-cols-4');
    for (const card of within(strip).getAllByTestId('kpi-card')) {
      expect(card.className).toMatch(/(^|\s)h-full(\s|$)/);
    }
  });

  it('does not offer an editor a link to Publish, which the menu does not offer either (AP-F4)', async () => {
    renderDashboard('editor');
    const strip = within(await screen.findByRole('region', { name: 'Pipeline totals' }));
    expect(strip.queryByRole('link', { name: /^To Publish/ })).not.toBeInTheDocument();
    expect(strip.getByRole('group', { name: 'To Publish: 2 of 28 pieces' })).toBeInTheDocument();
    expect(strip.getByRole('link', { name: /^To Review/ })).toBeInTheDocument();
  });

  it('keeps every label to three words at most', async () => {
    renderDashboard();
    const strip = within(await screen.findByRole('region', { name: 'Pipeline totals' }));
    for (const card of strip.getAllByTestId('kpi-card')) {
      const [label] = card.getAttribute('aria-label').split(':');
      expect(label.split(/\s+/).length, label).toBeLessThanOrEqual(3);
    }
  });
});
