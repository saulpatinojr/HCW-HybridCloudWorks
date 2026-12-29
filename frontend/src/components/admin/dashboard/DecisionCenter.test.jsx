/**
 * The dashboard's Decision Center (#1013, #1014): six tabs with counts, the
 * selected tab kept in `?decisions=` so Back from an item returns to it, rows
 * linked through lib/itemLinks.js, an empty state per tab, and the read
 * failing whole or source by source.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DecisionCenter, { useDecisions } from './DecisionCenter';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({ postJSON: (...args) => postJSON(...args) }));

const NOW = Date.parse('2026-10-08T12:00:00.000Z');

const item = (over) => ({
  priority: 'normal',
  detail: '',
  waitingSince: '2026-10-08T09:00:00.000Z',
  ...over,
});

const ITEMS = [
  item({
    id: 'content:sent-1',
    category: 'queues',
    kind: 'blog',
    title: 'Sent from Drafts',
    stage: 'review',
    status: 'in_review',
    href: '/admin/review-queue/sent-1?source=content',
    source: { collection: 'content', id: 'sent-1', Live: false },
  }),
  item({
    id: 'transcript:t1',
    category: 'pipelines',
    kind: 'transcript',
    title: 'Episode one',
    stage: 'approval',
    status: 'draft',
    waitingSince: '2026-10-06T12:00:00.000Z',
    href: '/admin/recording-hub?tab=transcripts&transcript=t1',
    source: { collection: 'podcast_transcripts', id: 't1' },
  }),
  item({
    id: 'alert:a1',
    category: 'governance',
    kind: 'alert',
    title: 'scheduled publish failures',
    stage: 'acknowledge',
    status: 'open',
    priority: 'high',
    waitingSince: '2026-10-01T12:00:00.000Z',
    href: '/admin/health?tab=alerts&alert=a1',
    source: { collection: 'workflow_alerts', id: 'a1' },
  }),
];

const source = (over) => ({
  count: 0,
  truncated: false,
  restricted: false,
  error: null,
  ...over,
});

const ANSWER = {
  success: true,
  items: ITEMS,
  counts: { all: 3, frameworks: 0, queues: 1, pipelines: 1, governance: 1, other: 0 },
  sources: [
    source({ id: 'review-queue', label: 'Review queue', category: 'queues', count: 1 }),
    source({ id: 'frameworks', label: 'Frameworks awaiting review', category: 'frameworks' }),
    source({
      id: 'podcast-transcripts',
      label: 'Podcast transcripts awaiting approval',
      category: 'pipelines',
      count: 1,
    }),
    source({
      id: 'workflow-alerts',
      label: 'Open workflow alerts',
      category: 'governance',
      count: 1,
    }),
  ],
  errors: [],
};

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
}

/** Home reads the decisions and hands them down; this stands in for it. */
function Home() {
  return <DecisionCenter load={useDecisions()} now={() => NOW} />;
}

function Detail() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Back
    </button>
  );
}

function renderAt(path = '/admin') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin" element={<Home />} />
        <Route path="/admin/*" element={<Detail />} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

const chips = () => within(screen.getByRole('group', { name: 'Show' }));
const chip = (name) => chips().getByRole('button', { name });
const chosen = () => chips().getByRole('button', { pressed: true });
const list = () => within(screen.getByRole('list', { name: 'Waiting for you' }));
const titles = () =>
  list()
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);
const row = (title) => screen.getByRole('heading', { name: title }).closest('li');
const buttons = () => list().getAllByRole('link');

beforeEach(() => {
  postJSON.mockReset();
  postJSON.mockResolvedValue(ANSWER);
});

describe('DecisionCenter', () => {
  it('reads getDecisionCenter and offers a chip for each kind that holds something', async () => {
    renderAt();
    await screen.findByText('Sent from Drafts');
    expect(postJSON).toHaveBeenCalledWith('getDecisionCenter', {});
    expect(
      chips()
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Everything 3', 'Queues 1', 'Pipelines 1', 'Governance 1']);
    expect(chosen()).toHaveTextContent('Everything');
  });

  it('offers no chips when everything waiting is of one kind', async () => {
    postJSON.mockResolvedValue({ ...ANSWER, items: [ITEMS[0]], counts: { all: 1, queues: 1 } });
    renderAt();
    await screen.findByText('Sent from Drafts');
    expect(screen.queryByRole('group', { name: 'Show' })).not.toBeInTheDocument();
  });

  it('lists everything newest first, each row with its kind, stage, wait, priority and one button', async () => {
    renderAt();
    await screen.findByText('Sent from Drafts');
    expect(titles()).toEqual(['Sent from Drafts', 'Episode one', 'scheduled publish failures']);
    expect(row('Sent from Drafts')).toHaveTextContent('Blog, Review, waiting 3 hours');
    expect(row('Episode one')).toHaveTextContent(
      'Podcast transcript, Awaiting approval, waiting 2 days'
    );
    expect(row('scheduled publish failures')).toHaveTextContent('High');
    expect(row('Sent from Drafts')).not.toHaveTextContent('High');
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual([
      'Review: Sent from Drafts',
      'Review: Episode one',
      'Open: scheduled publish failures',
    ]);
  });

  it('links each row through itemLinks: a content item by its stage, the rest by their deep link', async () => {
    postJSON.mockResolvedValue({
      ...ANSWER,
      items: [
        // The API's href is stale; the status says Editor.
        { ...ITEMS[0], status: 'approved', stage: 'editor', href: '/admin/review-queue/sent-1' },
        ITEMS[1],
        { ...ITEMS[2], href: 'https://evil.example/admin' },
      ],
    });
    renderAt();
    await screen.findByText('Sent from Drafts');
    expect(buttons().map((link) => link.getAttribute('href'))).toEqual([
      '/admin/editor/sent-1',
      '/admin/recording-hub?tab=transcripts&transcript=t1',
      '/admin',
    ]);
  });

  it('opens a waiting server deploy on GitHub in a new tab, and says so (#1971)', async () => {
    const deploy = item({
      id: 'server_deploy:server-deploy',
      category: 'governance',
      kind: 'server_deploy',
      title: 'Server changes are waiting for a deploy',
      stage: 'deploy',
      status: 'pending',
      href: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml',
      source: { collection: 'admin_config', id: 'server_deploy_watch' },
    });
    postJSON.mockResolvedValue({ ...ANSWER, items: [deploy] });
    renderAt();
    const link = await screen.findByRole('link', { name: /^Open: Server changes/ });
    expect(link).toHaveAttribute('href', deploy.href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(row(deploy.title)).toHaveTextContent('Server deploy, Run the deploy');
    expect(link).toHaveAccessibleName(/opens GitHub in a new tab/);
  });

  it('keeps the selected tab in the address, and Back from an item returns to it', async () => {
    renderAt();
    await screen.findByText('Sent from Drafts');
    fireEvent.click(chip(/Pipelines/));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin?decisions=pipelines');
    expect(titles()).toEqual(['Episode one']);

    fireEvent.click(screen.getByRole('link', { name: 'Review: Episode one' }));
    expect(screen.getByTestId('where')).toHaveTextContent(
      '/admin/recording-hub?tab=transcripts&transcript=t1'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await screen.findByText('Episode one');
    expect(screen.getByTestId('where')).toHaveTextContent('/admin?decisions=pipelines');
    expect(chosen()).toHaveTextContent('Pipelines');
    expect(screen.queryByText('Sent from Drafts')).not.toBeInTheDocument();
  });

  it('opens on the tab a link names, and drops the parameter for Everything', async () => {
    renderAt('/admin?decisions=governance');
    await screen.findByText('scheduled publish failures');
    expect(chosen()).toHaveTextContent('Governance');
    fireEvent.click(chip(/Everything/));
    expect(screen.getByTestId('where').textContent).toBe('/admin');
  });

  it('falls back to Everything for a tab that does not exist', async () => {
    renderAt('/admin?decisions=constructor');
    await screen.findByText('Sent from Drafts');
    expect(chosen()).toHaveTextContent('Everything');
  });

  it('says what would fill an empty tab', async () => {
    renderAt('/admin?decisions=frameworks');
    expect(await screen.findByText('No framework is waiting for review')).toBeInTheDocument();
    // The empty kind stays among the chips while it is the one chosen.
    expect(chosen()).toHaveTextContent('Frameworks 0');
  });

  it('says so when nothing at all is waiting', async () => {
    postJSON.mockResolvedValue({ ...ANSWER, items: [], counts: { all: 0 } });
    renderAt();
    expect(await screen.findByText('Nothing is waiting on you')).toBeInTheDocument();
  });

  it('names a source that could not be read, with its own page, and still shows the rest', async () => {
    postJSON.mockResolvedValue({
      ...ANSWER,
      items: [ITEMS[0], ITEMS[2]],
      sources: ANSWER.sources.map((row) =>
        row.id === 'podcast-transcripts'
          ? {
              ...row,
              count: 0,
              error: 'Podcast transcripts awaiting approval could not be read just now.',
            }
          : row
      ),
    });
    renderAt();
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Podcast transcripts awaiting approval could not be read');
    expect(
      within(notice).getByRole('link', { name: 'Open Podcast transcripts awaiting approval' })
    ).toHaveAttribute('href', '/admin/recording-hub?tab=transcripts');
    expect(screen.getByText('Sent from Drafts')).toBeInTheDocument();

    // On a tab the failed source does not feed, the notice is not shown.
    fireEvent.click(chip(/Governance/));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    postJSON.mockResolvedValue(ANSWER);
    fireEvent.click(chip(/Everything/));
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(postJSON).toHaveBeenCalledTimes(2);
  });

  it('shows the read failing whole as an error with Try again', async () => {
    postJSON.mockRejectedValueOnce(new Error('Failed to read the decisions waiting'));
    renderAt();
    expect(await screen.findByText('The decisions waiting could not be read')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('Sent from Drafts')).toBeInTheDocument();
  });

  it('says when a list shows only its newest, and what a role leaves out', async () => {
    postJSON.mockResolvedValue({
      ...ANSWER,
      sources: [
        ...ANSWER.sources.map((row) =>
          row.id === 'review-queue' ? { ...row, truncated: true } : row
        ),
        source({
          id: 'reminders',
          label: 'Reminders due or overdue',
          category: 'other',
          restricted: true,
        }),
      ],
    });
    renderAt();
    await screen.findByText('Sent from Drafts');
    expect(screen.getByRole('link', { name: 'Review queue' })).toHaveAttribute(
      'href',
      '/admin/review-queue'
    );
    expect(
      screen.getByText(/Not shown for your role: Reminders due or overdue/)
    ).toBeInTheDocument();
  });

  it('shows the first rows and the rest on request', async () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      item({
        id: `alert:a${i}`,
        category: 'governance',
        kind: 'alert',
        title: `Alert ${i}`,
        stage: 'acknowledge',
        status: 'open',
        href: `/admin/health?tab=alerts&alert=a${i}`,
        source: { collection: 'workflow_alerts', id: `a${i}` },
      })
    );
    postJSON.mockResolvedValue({ ...ANSWER, items: many, counts: { all: 20, governance: 20 } });
    renderAt();
    await screen.findByText('Alert 0');
    expect(buttons()).toHaveLength(15);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 20' }));
    expect(buttons()).toHaveLength(20);
  });

  it('does not read until it is enabled', () => {
    const Off = () => <DecisionCenter load={useDecisions(false)} />;
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Off />
      </MemoryRouter>
    );
    expect(postJSON).not.toHaveBeenCalled();
  });
});
