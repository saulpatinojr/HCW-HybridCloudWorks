import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RecordingHubPage from './RecordingHubPage';
import { SCRIPT_QUEUED_TOAST, describeSkip } from '@/components/admin/recording-hub/recordingView';
import { HostLine } from '@/components/admin/recording-hub/shared';

const postJSON = vi.fn();
const getJSON = vi.fn();
const sendJSON = vi.fn();
const mcpTool = vi.fn();
const toast = vi.fn();

// One function for every render, as the real hook gives (its `toast` is a
// module export). A new one each render changed the Library's fetch callback
// every render, so it fetched and redrew without end, and under load the
// router's address change never got a turn (#1951 phase 4).
const stableToast = (...args) => toast(...args);
vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: stableToast }),
}));

// Mutable so one test can drive the not-ready → ready sequence.
let authReady = true;
vi.mock('@/hooks/useAuthReady', () => ({
  useAuthReady: () => ({ authReady }),
}));

vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

vi.mock('@/lib/aiEngine', () => ({
  aiEngine: {
    mcpTool: (...args) => mcpTool(...args),
    syncMcpTools: vi.fn(async () => ({ ok: true, tools: [] })),
    testProvider: vi.fn(async () => ({})),
  },
  setMcpOAuthToken: vi.fn(),
}));

const transcripts = [
  {
    id: 'article_picking-a-state-backend',
    sourceKind: 'article',
    sourceId: 'content-1',
    sourceSlug: 'picking-a-state-backend',
    sourceTitle: 'Picking a state backend',
    sourceProvider: 'azure',
    title: 'State backends, spoken',
    status: 'draft',
    truncated: true,
    audioUrl: '/api/public/media/podcast/article/picking-a-state-backend.mp3',
    audioError: null,
    generatedAt: '2026-09-08T12:00:00.000Z',
    host: null,
  },
  {
    id: 'plaud_rec-1',
    sourceKind: 'plaud',
    sourceId: 'rec-1',
    sourceTitle: 'Landing zone review',
    title: 'Landing zones, retold',
    status: 'published',
    truncated: false,
    audioUrl: null,
    audioError: 'No speech provider is configured',
    generatedAt: '2026-09-08T13:00:00.000Z',
    // The shape host-publish.js records since #945: the status and Podbean's
    // code, never its description.
    host: {
      podbean: {
        episodeId: null,
        error: {
          status: 502,
          message: 'Podbean answered 502 while creating the episode (server_error).',
        },
      },
    },
  },
  {
    id: 'article_publishing',
    sourceKind: 'article',
    sourceId: 'content-2',
    sourceSlug: 'publishing-now',
    sourceTitle: 'Publishing now',
    sourceProvider: 'aws',
    title: 'On its way to the host',
    status: 'published',
    truncated: false,
    audioUrl: null,
    audioError: null,
    generatedAt: '2026-09-08T14:00:00.000Z',
    host: { podbean: { pending: true, jobId: 'job-7', queuedAt: '2026-09-08T14:01:00.000Z' } },
  },
  {
    id: 'article_skipped',
    sourceKind: 'article',
    sourceId: 'content-3',
    sourceSlug: 'skipped-host',
    sourceTitle: 'Skipped at the host',
    sourceProvider: 'gcp',
    title: 'Approved, nothing sent',
    status: 'failed',
    truncated: false,
    audioUrl: null,
    audioError: null,
    generatedAt: '2026-09-08T15:00:00.000Z',
    // The shape publish-transcript.js stores: the code in `skipped`, the
    // human sentence beside it in `reason`.
    host: {
      podbean: {
        skipped: 'not_configured',
        reason:
          'PODBEAN_CLIENT_ID and PODBEAN_CLIENT_SECRET are not set; seed both to publish episodes.',
        lastAttemptAt: '2026-09-08T15:01:00.000Z',
      },
    },
  },
  {
    id: 'article_live',
    sourceKind: 'article',
    sourceId: 'content-4',
    sourceSlug: 'live-on-the-host',
    sourceTitle: 'Live on the host',
    sourceProvider: 'azure',
    title: 'Out on the show',
    status: 'published',
    truncated: false,
    audioUrl: null,
    audioError: null,
    generatedAt: '2026-09-08T16:00:00.000Z',
    host: {
      podbean: {
        episodeId: 'EP-LIVE',
        permalinkUrl: 'https://podcast.hybridcloudworks.com/e/recorded-at-publish/',
        hostStatus: 'publish',
        publishedAt: '2026-09-08T16:05:00.000Z',
      },
    },
  },
];

/** What `cms/podcast/host/overview` answers: the live row for the published fixture, and one the hub never sent. */
const hostOverview = {
  success: true,
  configured: true,
  cached: true,
  fetchedAt: '2026-09-08T17:00:00.000Z',
  days: 30,
  range: { start: '2026-08-10', end: '2026-09-08' },
  show: { id: 'p1', title: 'Hybrid Cloud Insights', logo: null, website: null },
  episodes: [
    {
      transcriptId: 'article_live',
      episodeId: 'EP-LIVE',
      title: 'Out on the show',
      hostStatus: 'draft',
      permalinkUrl: 'https://podcast.hybridcloudworks.com/e/out-on-the-show/',
      publishTime: '2026-09-08T16:05:00.000Z',
      downloads: { total: 42, byDay: { '2026-09-07': 40, '2026-09-08': 2 } },
      error: null,
    },
    {
      transcriptId: null,
      episodeId: 'EP-HAND',
      title: 'Published by hand',
      hostStatus: 'publish',
      permalinkUrl: 'https://podcast.hybridcloudworks.com/e/by-hand/',
      publishTime: '2026-08-01T10:00:00.000Z',
      downloads: null,
      error: {
        status: 429,
        code: 'UPSTREAM',
        message: 'Podbean answered 429 while reading download statistics.',
        retryable: true,
      },
    },
  ],
  downloadsCapped: 0,
  errors: {},
};

const detail = {
  ...transcripts[1],
  summary: 'What the session decided.',
  transcript: [
    { speaker: 'Maya', text: 'Welcome back.' },
    { speaker: 'Elena', text: 'Speaker 2 said the hub owns DNS.' },
  ],
  attributionLeaks: ['Speaker 2'],
  source: {
    kind: 'plaud',
    recordingId: 'rec-1',
    durationMs: 120000,
    segmentCount: 40,
    segmentsIncluded: 40,
  },
};

/** The routes the page reads on mount and on demand. */
function routeGets({
  items = transcripts,
  connected = true,
  stored = [],
  plaudRefresh = {},
  overview = hostOverview,
  pieces = [],
} = {}) {
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/podcast/transcripts') return { success: true, items, total: items.length };
    if (route.startsWith('cms/podcast/host/overview')) {
      if (overview instanceof Error) throw overview;
      return overview;
    }
    if (route.startsWith('cms/podcast/transcripts/')) return { success: true, item: detail };
    if (route === 'public/podcasts?provider=main') {
      return {
        items: [{ id: 'ep-1', title: 'Episode one', publishedAt: '2026-09-01T00:00:00.000Z' }],
        mainFeedUrl: 'https://podcast.hybridcloudworks.com/feed.xml',
      };
    }
    if (route === 'cms/config/mcp-servers') {
      return {
        items: [
          {
            id: 'plaud',
            status: connected ? 'connected' : 'untested',
            hasOauthToken: connected,
            hasOauthRefreshToken: connected,
            ...plaudRefresh,
          },
        ],
      };
    }
    if (route.startsWith('cms/recordings')) {
      return { success: true, items: typeof stored === 'function' ? stored() : stored };
    }
    if (route.startsWith('cms/content?')) {
      if (pieces instanceof Error) throw pieces;
      return { success: true, items: pieces };
    }
    throw new Error(`unexpected GET ${route}`);
  });
}

/**
 * #576 replaced the two provider tabs (and Plaud's three sub-tabs) with five
 * duty tabs reached by `?tab=`. Rendering at a tab therefore means an initial
 * entry rather than a click, and `openTab` is one click where the old suite
 * needed two.
 */
const renderPage = (tab) =>
  render(
    <MemoryRouter
      initialEntries={[tab ? `/admin/recording-hub?tab=${tab}` : '/admin/recording-hub']}
    >
      <RecordingHubPage />
    </MemoryRouter>
  );

const openTab = (name) => fireEvent.click(screen.getByRole('tab', { name }));

/** The Plaud library and the upload forms share one tab now. */
const openRecordings = () => openTab('Recordings');
/** The Connect sub-tab became the Settings tab. */
const openSettings = () => openTab('Settings');

beforeEach(() => {
  vi.clearAllMocks();
  authReady = true;
  routeGets();
  mcpTool.mockResolvedValue({
    ok: true,
    result: JSON.stringify([
      {
        id: 'rec-1',
        name: 'Landing zone review',
        start_at: '2026-08-06T09:35:00.000Z',
        duration: 93010,
      },
    ]),
  });
  postJSON.mockResolvedValue({ ok: true, jobId: 'job-1' });
});

describe('Plaud connection check', () => {
  it('waits for auth, then checks once readiness flips', async () => {
    authReady = false;
    const { rerender } = renderPage();
    expect(screen.getByText('Checking Plaud…')).toBeInTheDocument();
    // Nothing is read before the token exists — not the transcripts either.
    await waitFor(() => expect(getJSON).not.toHaveBeenCalled());

    authReady = true;
    rerender(
      <MemoryRouter>
        <RecordingHubPage />
      </MemoryRouter>
    );
    expect(await screen.findByText('Plaud connected')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/config/mcp-servers');
  });

  it('reads a thrown check as unknown, not disconnected, and can check again', async () => {
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/config/mcp-servers') throw new Error('Not authenticated. Please sign in.');
      return { items: [] };
    });
    renderPage();
    expect(await screen.findByText('Plaud status unknown')).toBeInTheDocument();
    expect(screen.queryByText('Plaud disconnected')).not.toBeInTheDocument();

    routeGets();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Plaud connected')).toBeInTheDocument();
  });

  it('says disconnected only when the check ran and said so', async () => {
    routeGets({ connected: false });
    renderPage();
    expect(await screen.findByText('Plaud disconnected')).toBeInTheDocument();
  });

  it('shows when the 12-hour refresh timer last ran (#358)', async () => {
    // The rotation had no witness anywhere a person can reach: the timer
    // writes lastTokenRefresh to the document and logs its success at
    // Information, and T-719 cut host verbosity to Warning, so the trace is
    // not ingested either. "Armed" and "has actually run" looked identical
    // from every surface, which is the T-766 defect in a different timer.
    routeGets({ connected: true, plaudRefresh: { lastTokenRefresh: '2026-09-10T12:00:00.000Z' } });
    renderPage();
    openSettings();
    expect(await screen.findByText(/Auto-refresh last ran/i)).toBeInTheDocument();
  });

  it('does not claim a rotation never happened before the read answers', async () => {
    // Printing "never" for a read that has not landed would be a claim rather
    // than a measurement - the same distinction `unknown` and `disconnected`
    // draw above.
    routeGets({ connected: true });
    renderPage();
    openSettings();
    expect(await screen.findByText(/not since this token was stored/i)).toBeInTheDocument();
  });

  it('clears the rotation panel when a later check throws, so one half is not confident', async () => {
    // A thrown read sets the banner to unknown. Leaving refreshState behind
    // would show the LAST successful rotation as though it were current,
    // under a banner saying the connection is unknown - two panels
    // disagreeing about the same read. Driven through an authReady flip,
    // which is the real path a re-read takes after a first success: the
    // "Check again" button only exists once the state is already unknown.
    let calls = 0;
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/config/mcp-servers') {
        calls += 1;
        if (calls === 1) {
          return {
            items: [
              {
                id: 'plaud',
                status: 'connected',
                hasOauthToken: true,
                hasOauthRefreshToken: true,
                lastTokenRefresh: '2026-09-10T12:00:00.000Z',
              },
            ],
          };
        }
        throw new Error('Not authenticated. Please sign in.');
      }
      if (route === 'cms/podcast/transcripts') return { success: true, items: [], total: 0 };
      if (route === 'public/podcasts?provider=main') return { items: [] };
      if (route.startsWith('cms/recordings')) return { success: true, items: [] };
      throw new Error(`unexpected GET ${route}`);
    });

    authReady = true;
    const { rerender } = renderPage();
    openSettings();
    expect(await screen.findByText(/Auto-refresh last ran/i)).toBeInTheDocument();

    authReady = false;
    rerender(
      <MemoryRouter>
        <RecordingHubPage />
      </MemoryRouter>
    );
    authReady = true;
    rerender(
      <MemoryRouter>
        <RecordingHubPage />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.queryByText(/Auto-refresh last ran/i)).toBeNull());
  });

  it('does not render a label with a blank value for an unreadable timestamp', async () => {
    // `fmtWhen` returns '' for anything unparseable. Rendering the row anyway
    // produces "Access token expires:" followed by nothing, which reads as a
    // broken page rather than a missing value - and a present-but-unreadable
    // lastTokenRefresh must not claim the timer never ran.
    routeGets({
      connected: true,
      plaudRefresh: { lastTokenRefresh: 'not-a-date', oauthExpiresAt: 'not-a-date' },
    });
    renderPage();
    openSettings();
    expect(await screen.findByText(/timestamp could not be read/i)).toBeInTheDocument();
    expect(screen.queryByText(/Access token expires:/i)).toBeNull();
    expect(screen.queryByText(/not since this token was stored/i)).toBeNull();
  });

  it('hides the auto-refresh row when no refresh token is stored', async () => {
    // The banner already says the access token expires on its own in that
    // case. "Auto-refresh last ran: not since this token was stored" beside
    // it implies a refresh token exists and simply has not fired yet.
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/config/mcp-servers') {
        return {
          items: [
            {
              id: 'plaud',
              status: 'connected',
              hasOauthToken: true,
              hasOauthRefreshToken: false,
              oauthExpiresAt: Date.parse('2026-09-11T12:00:00.000Z'),
            },
          ],
        };
      }
      if (route === 'cms/podcast/transcripts') return { success: true, items: [], total: 0 };
      if (route === 'public/podcasts?provider=main') return { items: [] };
      if (route.startsWith('cms/recordings')) return { success: true, items: [] };
      throw new Error(`unexpected GET ${route}`);
    });
    renderPage();
    openSettings();
    // The expiry still shows, and matters more here than anywhere: it is when
    // the connection stops working.
    expect(await screen.findByText(/Access token expires:/i)).toBeInTheDocument();
    expect(screen.queryByText(/Auto-refresh last ran/i)).toBeNull();
  });

  it('surfaces a failed rotation, not just the connected banner', async () => {
    routeGets({
      connected: true,
      // The sentence plaud-token.js stores since #945: the status and the
      // OAuth code, never Plaud's body.
      plaudRefresh: {
        lastTokenRefreshError: 'Plaud refused the token refresh (HTTP 400 invalid_grant).',
      },
    });
    renderPage();
    openSettings();
    expect(
      await screen.findByText(/Plaud refused the token refresh \(HTTP 400 invalid_grant\)/)
    ).toBeInTheDocument();
  });
});

describe('Podcast tab', () => {
  it('lists transcripts with their source chip, status, badges and player', async () => {
    renderPage();

    expect(await screen.findByText('State backends, spoken')).toBeInTheDocument();
    // Article chip links to the editor and to the public page.
    expect(screen.getByRole('link', { name: 'Picking a state backend' })).toHaveAttribute(
      'href',
      '/admin/editor/content-1'
    );
    expect(
      screen.getByRole('link', { name: 'Open Picking a state backend on the site' })
    ).toHaveAttribute('href', '/azure/blog/picking-a-state-backend');
    expect(screen.getByText('truncated')).toBeInTheDocument();
    expect(screen.getByLabelText('Audio: State backends, spoken')).toHaveAttribute(
      'src',
      '/api/public/media/podcast/article/picking-a-state-backend.mp3'
    );

    // Recording chip carries the recording title; the audio failure is a badge.
    expect(screen.getByText('plaud')).toBeInTheDocument();
    expect(screen.getByText('Landing zone review')).toBeInTheDocument();
    expect(screen.getByText('audio failed')).toBeInTheDocument();
    // Three: the failed host publish, the pending one, and the one live on Podbean (#1115).
    expect(screen.getAllByText('published')).toHaveLength(3);

    // The episodes moved to their own tab in #576, and are asserted there.
    expect(screen.queryByText('Episode one')).not.toBeInTheDocument();
  });

  it('shows the show\u2019s episodes on the Episodes tab, read-only', async () => {
    renderPage('episodes');
    expect(await screen.findByText('Episode one')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /RSS feed/ })).toHaveAttribute(
      'href',
      'https://podcast.hybridcloudworks.com/feed.xml'
    );
    // Nothing to approve here: review lives on Transcripts.
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
  });

  it('renders a skipped host publish as its reason sentence, never the bare code', async () => {
    renderPage();
    expect(
      await screen.findByText(
        'Host: skipped — PODBEAN_CLIENT_ID and PODBEAN_CLIENT_SECRET are not set; seed both to publish episodes.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/not_configured/)).not.toBeInTheDocument();
  });

  it('falls back to a readable phrase per skip code when no reason was stored', () => {
    expect(describeSkip({ skipped: 'no_audio' })).toBe(
      'the transcript has no audio, so nothing was sent to Podbean'
    );
    expect(describeSkip({ skipped: 'not_published' })).toMatch(/returned to draft/);
    expect(describeSkip({ skipped: 'not_configured' })).toMatch(/Podbean is not configured/);
    expect(describeSkip({ skipped: 'something_new' })).toBe('something_new');
    expect(describeSkip({ skipped: 'no_audio', reason: '  ' })).toMatch(/no audio/);
    render(<HostLine item={{ id: 'x', host: { podbean: { skipped: 'no_audio' } } }} />);
    expect(
      screen.getByText(
        'Host: skipped — the transcript has no audio, so nothing was sent to Podbean'
      )
    ).toBeInTheDocument();
  });

  it('links a published episode to its Podbean page, and only to an https one', () => {
    const published = (permalinkUrl) => ({
      id: 'x',
      host: {
        podbean: { episodeId: 'IWPNG2FB3F', publishedAt: '2026-10-13T10:00:00.000Z', permalinkUrl },
      },
    });
    const { unmount } = render(
      <HostLine item={published('https://podcast.hybridcloudworks.com/e/landing-zones/')} />
    );
    expect(screen.getByText(/Host: Published to Podbean/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the episode on Podbean' })).toHaveAttribute(
      'href',
      'https://podcast.hybridcloudworks.com/e/landing-zones/'
    );
    unmount();

    // A stored value that is not https is shown as published, never linked.
    render(<HostLine item={published('javascript:alert(1)')} />);
    expect(screen.getByText(/Host: Published to Podbean/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open the episode on Podbean' })).toBeNull();
  });

  it('shows "publishing…" while approval’s host job is pending', async () => {
    renderPage();
    expect(await screen.findByText(/Host: publishing…/)).toHaveTextContent('(job job-7)');
  });

  it('approves a draft through the review route, reads its 202 body, and reloads', async () => {
    // The review route answers 202 with the queued host job while a publish
    // is in flight; postJSON returns the body for 200 and 202 alike.
    postJSON.mockResolvedValueOnce({
      success: true,
      id: 'article_picking-a-state-backend',
      status: 'published',
      jobId: 'job-8',
      host: { pending: true, jobId: 'job-8' },
    });
    renderPage();
    await screen.findByText('State backends, spoken');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/review', {
        id: 'article_picking-a-state-backend',
        status: 'published',
      })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Transcript approved',
          description: 'State backends, spoken. Publishing to Podbean (job job-8).',
        })
      )
    );
    // Reloaded after the review.
    expect(getJSON.mock.calls.filter(([r]) => r === 'cms/podcast/transcripts')).toHaveLength(2);
  });

  it('returns a published transcript to draft and shows the API refusal verbatim', async () => {
    postJSON.mockRejectedValueOnce(new Error('Forbidden'));
    renderPage();
    await screen.findByText('Landing zones, retold');
    // Two published rows carry the button; the Plaud one is listed first.
    fireEvent.click(screen.getAllByRole('button', { name: 'Return to draft' })[0]);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/review', {
        id: 'plaud_rec-1',
        status: 'draft',
      })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Review not saved', description: 'Forbidden' })
      )
    );
  });

  it('shows the host error with a Retry that treats a 404 as "not deployed yet"', async () => {
    postJSON.mockRejectedValueOnce(
      new Error(
        'cms/podcast/transcripts/plaud_rec-1/publish failed with HTTP 404. Try again or check the logs.'
      )
    );
    renderPage();
    expect(
      await screen.findByText(
        'Host: Podbean answered 502 while creating the episode (server_error).'
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/plaud_rec-1/publish', {})
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Host retry is not available yet' })
      )
    );
    // A plain toast, not a destructive one.
    expect(toast.mock.calls.at(-1)[0].variant).toBeUndefined();
  });

  it('opens the review view with the source beside the transcript and the attribution warning', async () => {
    renderPage();
    await screen.findByText('Landing zones, retold');
    fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[1]);

    expect(await screen.findByText('Welcome back.')).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/podcast/transcripts/plaud_rec-1');
    expect(screen.getByText('rec-1')).toBeInTheDocument();
    const warning = screen.getByRole('alert');
    expect(warning).toHaveTextContent('repeats 1 speaker label');
    expect(within(warning).getByText('Speaker 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back to transcripts' }));
    expect(await screen.findByText('State backends, spoken')).toBeInTheDocument();
  });
});

describe('Plaud tab', () => {
  it('lists the library through the MCP proxy and queues a script for one recording', async () => {
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();

    expect(await screen.findByText('Landing zone review')).toBeInTheDocument();
    expect(mcpTool).toHaveBeenCalledWith('plaud', 'list_files', { page: 1, page_size: 20 });

    fireEvent.click(screen.getByRole('button', { name: 'Script this: Landing zone review' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/generate-from-recording', {
        recordingId: 'rec-1',
      })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Podcast script queued',
          description: SCRIPT_QUEUED_TOAST,
        })
      )
    );
  });

  it('lists stored recordings under the library with their own Script this', async () => {
    routeGets({
      stored: [
        {
          id: 'u1',
          title: 'Uploaded stand-up',
          source: 'plaud-embedded',
          status: 'new',
          durationMs: 120000,
        },
      ],
    });
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();

    expect(await screen.findByText('Uploaded stand-up')).toBeInTheDocument();
    expect(screen.getByText('Plaud Embedded')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Script this: Uploaded stand-up' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/generate-from-recording', {
        storedRecordingId: 'u1',
      })
    );
  });

  it('shows the summary kept with a stored recording, and offers an audio class on both lists', async () => {
    routeGets({
      stored: [
        {
          id: 'u1',
          title: 'Uploaded stand-up',
          source: 'plaud-embedded',
          summary: 'Kept summary.',
        },
        { id: 'u2', title: 'No summary', source: 'manual_upload' },
      ],
    });
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();

    expect(await screen.findByText('Kept summary.')).toBeInTheDocument();
    expect(screen.getAllByText('Summary kept with it')).toHaveLength(1);
    for (const name of ['Uploaded stand-up', 'No summary', 'Landing zone review']) {
      expect(
        await screen.findByRole('button', { name: `Make an audio class: ${name}` })
      ).toBeInTheDocument();
    }
  });

  it('shows the door refusal verbatim when scripting is not queued', async () => {
    postJSON.mockRejectedValueOnce(
      new Error('Plaud is not connected, or its authorization was revoked')
    );
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Script this: Landing zone review' })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Not queued',
          description: 'Plaud is not connected, or its authorization was revoked',
          variant: 'destructive',
        })
      )
    );
  });

  it('asks for the Connect tab when Plaud is not connected, and still lists stored recordings', async () => {
    routeGets({
      connected: false,
      stored: [{ id: 'p1', title: 'Pasted notes', source: 'manual_upload' }],
    });
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();
    expect(await screen.findByText('Connect your Plaud account first.')).toBeInTheDocument();
    expect(await screen.findByText('Pasted notes')).toBeInTheDocument();
    expect(mcpTool).not.toHaveBeenCalled();
  });

  it('uploads audio as base64 and shows the queued state', async () => {
    postJSON.mockResolvedValueOnce({ ok: true, jobId: 'job-9', uploadPath: 'uploads/u.mp3' });
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();

    const file = new File(['abc'], 'standup.mp3', { type: 'audio/mpeg' });
    fireEvent.change(screen.getByLabelText('Audio file'), { target: { files: [file] } });
    // The title defaults to the file name, minus the extension.
    expect(screen.getByLabelText('Title')).toHaveValue('standup');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Stand-up' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload & transcribe' }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/recordings/upload', {
        title: 'Stand-up',
        fileName: 'standup.mp3',
        contentType: 'audio/mpeg',
        dataBase64: Buffer.from('abc').toString('base64'),
      })
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Queued: Stand-up (standup.mp3) — job job-9'
    );
  });

  it('keeps the manual transcript paste as a sub-section of Upload', async () => {
    renderPage();
    await screen.findByText('State backends, spoken');
    openRecordings();
    expect(screen.getByText('Paste a transcript')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Recording' })).toBeInTheDocument();
  });
});

describe('the duty tabs (#576)', () => {
  it('opens on Transcripts when there is no ?tab=', async () => {
    renderPage();
    expect(await screen.findByText('State backends, spoken')).toBeInTheDocument();
    const selected = within(screen.getByRole('tablist', { name: 'Recording Hub' }))
      .getAllByRole('tab')
      .find((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveTextContent('Transcripts');
  });

  it('shows the tab a deep link names', async () => {
    renderPage('recordings');
    expect(await screen.findByText('Landing zone review')).toBeInTheDocument();
  });

  it('sends the old provider ids to where their content went', async () => {
    // `podcast` and `plaud` are the only two ids this page ever had, so every
    // link written before #576 uses one of them.
    renderPage('podcast');
    expect(await screen.findByText('State backends, spoken')).toBeInTheDocument();
  });

  it('sends a Plaud sub-tab id to the duty that absorbed it', async () => {
    renderPage('connect');
    expect(await screen.findByText('How to connect')).toBeInTheDocument();
    // And the Settings-only section that came with the move.
    expect(screen.getByRole('heading', { name: 'Set elsewhere' })).toBeInTheDocument();
  });

  it('shows Transcripts for an unknown tab rather than a header with nothing under it', async () => {
    renderPage('nope');
    expect(await screen.findByText('State backends, spoken')).toBeInTheDocument();
  });
});

describe('Distribution tab', () => {
  it('groups the host records by state, failures first', async () => {
    renderPage('distribution');
    // The fixture carries a failed publish and a skipped one; both are named
    // by their group heading rather than buried under a transcript row.
    expect(await screen.findByRole('region', { name: 'Failed to publish' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Skipped' })).toBeInTheDocument();
  });

  it('carries the retry, and treats a 404 as "not deployed yet"', async () => {
    postJSON.mockRejectedValueOnce(new Error('publish failed with HTTP 404'));
    renderPage('distribution');
    const failed = await screen.findByRole('region', { name: 'Failed to publish' });
    fireEvent.click(within(failed).getByRole('button', { name: /retry/i }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Host retry is not available yet' })
      )
    );
  });

  it('shows the feed link beside the records', async () => {
    renderPage('distribution');
    expect(await screen.findByRole('link', { name: /Feed/ })).toHaveAttribute(
      'href',
      'https://podcast.hybridcloudworks.com/feed.xml'
    );
  });
});

describe('Distribution tab — the Podbean overview (#1115)', () => {
  it('reads the overview once Distribution mounts, and not for the other tabs', async () => {
    renderPage('transcripts');
    await screen.findByText('State backends, spoken');
    expect(
      getJSON.mock.calls.filter(([r]) => r.startsWith('cms/podcast/host/overview'))
    ).toHaveLength(0);
    openTab('Distribution');
    await screen.findByText(/Podbean read/);
    expect(getJSON).toHaveBeenCalledWith('cms/podcast/host/overview');
  });

  it('shows Podbean’s live status, the episode page and the downloads under the published record', async () => {
    renderPage('distribution');
    const published = await screen.findByRole('region', { name: 'Published to Podbean' });
    // The record line says what the publish job saw; the Podbean line says what is true now.
    expect(
      within(published).getByText('Host: Published to Podbean', { exact: false })
    ).toBeInTheDocument();
    expect(within(published).getByText('Draft on Podbean')).toBeInTheDocument();
    expect(within(published).getByRole('link', { name: /Episode page/ })).toHaveAttribute(
      'href',
      'https://podcast.hybridcloudworks.com/e/out-on-the-show/'
    );
    expect(within(published).getByText('42 downloads, last 30 days')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Podbean read .*\(cached\)/);
  });

  it('lists the episodes the show has that this hub never sent, with their own read failure', async () => {
    renderPage('distribution');
    const also = await screen.findByRole('region', { name: 'Also on Podbean' });
    expect(within(also).getByText('Published by hand')).toBeInTheDocument();
    expect(within(also).getByText('Live')).toBeInTheDocument();
    expect(
      within(also).getByText('Podbean answered 429 while reading download statistics.')
    ).toBeInTheDocument();
    expect(within(also).queryByText(/downloads, last/)).not.toBeInTheDocument();
  });

  it('Refresh asks the route for a live read', async () => {
    renderPage('distribution');
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh from Podbean' }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith('cms/podcast/host/overview?refresh=1')
    );
  });

  it('says so when Podbean is not configured, and shows no live line', async () => {
    routeGets({
      overview: {
        success: true,
        configured: false,
        reason: 'Podbean publishing is not configured: PODBEAN_CLIENT_SECRET is not set.',
      },
    });
    renderPage('distribution');
    expect(
      await screen.findByText(
        'Podbean publishing is not configured: PODBEAN_CLIENT_SECRET is not set.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/downloads, last/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Also on Podbean' })).not.toBeInTheDocument();
  });

  it('a failed overview read is an alert, with the records still listed', async () => {
    routeGets({ overview: new Error('overview failed with HTTP 502') });
    renderPage('distribution');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not read Podbean: overview failed with HTTP 502'
    );
    // The records come from the transcripts read, which lands on its own schedule beside the overview's.
    expect(await screen.findByRole('region', { name: 'Published to Podbean' })).toBeInTheDocument();
    expect(screen.queryByText(/downloads, last/)).not.toBeInTheDocument();
  });
});

describe('a stored recording in the Pipeline (#1951 phase 4)', () => {
  const STORED = {
    id: 'stored-1',
    title: 'Example stored recording',
    transcript: 'Made-up words that are never shown in a label.',
    source: 'manual_upload',
    status: 'routed',
    createdAt: '2026-11-02T10:00:00.000Z',
  };
  const PIECE = {
    id: 'piece-1',
    title: 'Example piece from a recording',
    contentStatus: 'draft',
    originRef: {
      page: 'recording-hub',
      id: 'stored-1',
      part: null,
      label: 'Example stored recording',
    },
  };
  const PIECES_ROUTE =
    'cms/content?originPage=recording-hub&originId=stored-1&sort=updatedAt&limit=500';
  const renderAt = (search) =>
    render(
      <MemoryRouter initialEntries={[`/admin/recording-hub?${search}`]}>
        <RecordingHubPage />
      </MemoryRouter>
    );
  const toggleOf = (name) => screen.findByRole('button', { name: `In the pipeline: ${name}` });

  it('opens the linked recording with its pieces, read from the content records', async () => {
    routeGets({ connected: false, stored: [STORED], pieces: [PIECE] });
    renderAt('tab=recordings&recording=stored-1');
    const pipeline = await screen.findByTestId('record-pipeline');
    expect(await within(pipeline).findByText(PIECE.title)).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith(PIECES_ROUTE);
    const toggle = await toggleOf('Example stored recording');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle.closest('[data-linked]')).toHaveAttribute('aria-current', 'true');
    // The old `routed` mark is a stale copy of one draft's state; it is not shown.
    expect(screen.queryByText('routed')).toBeNull();
  });

  it('reads no pipeline until a recording is opened, then reads only that one', async () => {
    routeGets({ connected: false, stored: [STORED], pieces: [PIECE] });
    renderAt('tab=recordings');
    const toggle = await toggleOf('Example stored recording');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.closest('[data-linked]')).toBeNull();
    expect(getJSON.mock.calls.some(([route]) => route.startsWith('cms/content?'))).toBe(false);
    fireEvent.click(toggle);
    expect(await screen.findByText(PIECE.title)).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith(PIECES_ROUTE);
  });

  it('starts one draft with the recording as its origin, however often Create draft is pressed', async () => {
    routeGets({ connected: false, stored: [STORED], pieces: [] });
    let answer;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    renderAt('tab=recordings&recording=stored-1');
    const pipeline = await screen.findByTestId('record-pipeline');
    fireEvent.click(
      within(pipeline).getByRole('button', { name: 'Draft a piece for Example stored recording' })
    );
    fireEvent.change(screen.getByLabelText('Working title'), {
      target: { value: 'Example piece from a recording' },
    });
    const create = screen.getByRole('button', { name: 'Create draft' });
    fireEvent.click(create);
    fireEvent.click(create);
    await waitFor(() => expect(create).toBeDisabled());
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith('cms/drafts', {
      fields: { title: 'Example piece from a recording', tags: [] },
      originRef: { page: 'recording-hub', id: 'stored-1' },
    });
    answer({ ok: true, draft: { id: 'draft-1' } });
    await waitFor(() => expect(screen.queryByLabelText('Working title')).toBeNull());
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('against a server without the Recording Hub hand-off, says so and the Page still works', async () => {
    const older = 'originRef.page must be one of: ambassador, speaking, certifications';
    routeGets({
      connected: false,
      stored: [STORED],
      pieces: new Error('originPage must be one of: ambassador, speaking, certifications'),
    });
    postJSON.mockImplementation(async (route) => {
      if (route === 'cms/drafts') throw new Error(older);
      return { ok: true, jobId: 'job-1' };
    });
    renderAt('tab=recordings&recording=stored-1');
    const pipeline = await screen.findByTestId('record-pipeline');
    expect(
      await within(pipeline).findByText(/Could not read the pipeline: originPage must be one of/)
    ).toBeInTheDocument();
    fireEvent.click(
      within(pipeline).getByRole('button', { name: 'Draft a piece for Example stored recording' })
    );
    fireEvent.change(screen.getByLabelText('Working title'), {
      target: { value: 'Example piece' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(older);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // The rest of the card still works: Script this queues as before.
    await waitFor(() => expect(screen.queryByLabelText('Working title')).toBeNull());
    const scriptButtons = screen.getAllByRole('button', { name: /Script this/ });
    fireEvent.click(scriptButtons[scriptButtons.length - 1]);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/podcast/transcripts/generate-from-recording', {
        storedRecordingId: 'stored-1',
      })
    );
  });

  it('says so when the linked recording is not among the newest stored ones', async () => {
    routeGets({ connected: false, stored: [STORED] });
    renderAt('tab=recordings&recording=stored-older');
    expect(
      await screen.findByText('The linked recording is not among the 50 newest stored recordings.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('record-pipeline')).toBeNull();
  });

  it('Create Content opens the copy a Plaud recording already has, and stores no second one', async () => {
    const copy = { ...STORED, id: 'stored-5', title: 'Landing zone review', plaudId: 'rec-1' };
    routeGets({ connected: true, stored: [copy], pieces: [] });
    renderAt('tab=recordings');
    await toggleOf('Landing zone review');
    fireEvent.click(await screen.findByRole('button', { name: /Create Content/ }));
    const toggle = await toggleOf('Landing zone review');
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'));
    expect(postJSON).not.toHaveBeenCalledWith('cms/recordings', expect.anything());
    expect(mcpTool).not.toHaveBeenCalledWith('plaud', 'get_transcript', expect.anything());
  });

  it('says the stored list could not be read, rather than that nothing is stored', async () => {
    routeGets({ connected: false });
    const base = getJSON.getMockImplementation();
    getJSON.mockImplementation(async (route) => {
      if (route.startsWith('cms/recordings')) throw new Error('Request failed');
      return base(route);
    });
    renderAt('tab=recordings&recording=stored-1');
    expect(await screen.findByText('Could not read the stored recordings.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing stored yet.')).toBeNull();
    expect(screen.queryByText(/not among the 50 newest/)).toBeNull();
  });

  it('Create Content stores a copy of a Plaud recording and opens the copy with its box', async () => {
    let stored = [];
    routeGets({ connected: true, stored: () => stored, pieces: [] });
    mcpTool.mockImplementation(async (_server, tool) => {
      if (tool === 'get_transcript') return { ok: true, result: 'Made-up transcript words.' };
      return {
        ok: true,
        result: JSON.stringify([{ id: 'rec-1', name: 'Landing zone review', duration: 93010 }]),
      };
    });
    postJSON.mockImplementation(async (route) => {
      if (route === 'cms/recordings') {
        stored = [{ ...STORED, id: 'stored-9', title: 'Landing zone review', source: 'plaud_mcp' }];
        return { success: true, id: 'stored-9' };
      }
      return { ok: true };
    });
    renderAt('tab=recordings');
    fireEvent.click(await screen.findByRole('button', { name: /Create Content/ }));
    const toggle = await toggleOf('Landing zone review');
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith(
        'cms/content?originPage=recording-hub&originId=stored-9&sort=updatedAt&limit=500'
      )
    );
    // No AI draft and no `routed` mark from Create Content itself.
    expect(postJSON).not.toHaveBeenCalledWith('createContentFromRecording', expect.anything());
    expect(sendJSON).not.toHaveBeenCalled();
  });
});

describe('a recording drafted before its list existed (#1951 phase 4, review W-1)', () => {
  const ROUTED = {
    id: 'stored-1',
    title: 'Example stored recording',
    source: 'plaud_mcp',
    status: 'routed',
    contentId: 'c-old',
    createdAt: '2026-11-02T10:00:00.000Z',
  };
  const renderAt = (search) =>
    render(
      <MemoryRouter initialEntries={[`/admin/recording-hub?${search}`]}>
        <RecordingHubPage />
      </MemoryRouter>
    );

  it('keeps a link to the draft when the list does not hold it', async () => {
    routeGets({ connected: false, stored: [ROUTED], pieces: [] });
    renderAt('tab=recordings&recording=stored-1');
    const note = await screen.findByTestId('earlier-draft');
    expect(note).toHaveTextContent('Drafted before this list existed:');
    expect(within(note).getByRole('link', { name: 'Open in the Editor' })).toHaveAttribute(
      'href',
      '/admin/editor/c-old'
    );
  });

  it('keeps the link when the list could not be read (the server live today refuses it)', async () => {
    routeGets({
      connected: false,
      stored: [ROUTED],
      pieces: new Error('originPage must be one of: ambassador, speaking, certifications'),
    });
    renderAt('tab=recordings&recording=stored-1');
    expect(await screen.findByText(/Could not read the pipeline/)).toBeInTheDocument();
    expect(
      within(screen.getByTestId('earlier-draft')).getByRole('link', { name: 'Open in the Editor' })
    ).toHaveAttribute('href', '/admin/editor/c-old');
  });

  it('shows no second link when the list already holds that draft', async () => {
    const piece = {
      id: 'c-old',
      title: 'Example earlier draft',
      contentStatus: 'draft',
      originRef: { page: 'recording-hub', id: 'stored-1', part: null, label: 'x' },
    };
    routeGets({ connected: false, stored: [ROUTED], pieces: [piece] });
    renderAt('tab=recordings&recording=stored-1');
    expect(await screen.findByText('Example earlier draft')).toBeInTheDocument();
    expect(screen.queryByTestId('earlier-draft')).toBeNull();
  });
});

describe('Create Content pressed twice before the list is read again (review W-2)', () => {
  it('stores one copy and opens it both times', async () => {
    let reads = 0;
    routeGets({ connected: true, pieces: [] });
    const base = getJSON.getMockImplementation();
    getJSON.mockImplementation(async (route) => {
      if (route.startsWith('cms/recordings')) {
        reads += 1;
        // The first read answers; every later one never does, so the second
        // press happens before the list has been read again.
        if (reads === 1) return { success: true, items: [] };
        return new Promise(() => {});
      }
      return base(route);
    });
    mcpTool.mockImplementation(async (_server, tool) => {
      if (tool === 'get_transcript') return { ok: true, result: 'Made-up transcript words.' };
      return {
        ok: true,
        result: JSON.stringify([{ id: 'rec-1', name: 'Landing zone review', duration: 93010 }]),
      };
    });
    postJSON.mockImplementation(async (route) =>
      route === 'cms/recordings' ? { success: true, id: 'stored-9' } : { ok: true }
    );
    render(
      <MemoryRouter initialEntries={['/admin/recording-hub?tab=recordings']}>
        <RecordingHubPage />
      </MemoryRouter>
    );
    const create = await screen.findByRole('button', { name: /Create Content/ });
    fireEvent.click(create);
    await waitFor(() =>
      expect(postJSON.mock.calls.filter(([route]) => route === 'cms/recordings')).toHaveLength(1)
    );
    await waitFor(() => expect(create).not.toBeDisabled());
    expect(reads).toBe(2);
    fireEvent.click(create);
    // The second press says it opened the copy already stored.
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: 'Opened the stored copy' })
      )
    );
    // Let the second press finish; it must not have stored another copy.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(postJSON.mock.calls.filter(([route]) => route === 'cms/recordings')).toHaveLength(1);
    expect(mcpTool.mock.calls.filter(([, tool]) => tool === 'get_transcript')).toHaveLength(1);
  });
});
