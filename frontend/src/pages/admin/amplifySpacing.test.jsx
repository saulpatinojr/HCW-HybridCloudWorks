/**
 * The Amplify group after the spacing pass (#1951): Newsletter hub, Social
 * Hub, Link hub, Recording hub and Calendar.
 *
 * Two things are held here, card by card:
 *
 *   - An explanation that moved behind the question mark beside a heading is
 *     not on the page until that question mark is pressed, and is in its card
 *     afterwards. Each test checks the page first, then opens the card.
 *   - A line that says what a button does, or what leaves the site, stays on
 *     the page with no press.
 *
 * Every answer from the server is left waiting, so each card draws its
 * heading and its fixed lines and nothing else; no request leaves the test.
 * The Newsletter settings card, the Calendar alerts card and the Add a Post
 * form are held in their own test files.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const waiting = () => new Promise(() => {});
const getJSON = vi.fn(waiting);
const postJSON = vi.fn(waiting);
const sendJSON = vi.fn(waiting);

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/admin/social/usePublerAccounts', () => ({
  default: () => ({
    accounts: [{ id: 'acct-1', name: 'Example account', provider: 'linkedin' }],
    status: 'ready',
    error: '',
    reason: '',
  }),
}));
vi.mock('recharts', () => ({}));
let socialQueue = {};
vi.mock('@/components/admin/social/useSocialQueue', () => ({ default: () => socialQueue }));

import SenderCard from '@/components/admin/newsletter/settings/SenderCard';
import ResendDomains from '@/components/admin/newsletter/settings/ResendDomains';
import ResendEmails from '@/components/admin/newsletter/settings/ResendEmails';
import ResendLogs from '@/components/admin/newsletter/settings/ResendLogs';
import NewsletterPublished from '@/components/admin/newsletter/NewsletterPublished';
import AccountsTab from '@/components/admin/social/AccountsTab';
import SocialSettingsTab from '@/components/admin/social/SettingsTab';
import PublishedTab from '@/components/admin/social/PublishedTab';
import LinkieSettingsTab from '@/components/admin/linkie/SettingsTab';
import PushContent from '@/components/admin/linkie/PushContent';
import EpisodesTab from '@/components/admin/recording-hub/EpisodesTab';
import DistributionTab from '@/components/admin/recording-hub/DistributionTab';
import RecordingSettingsTab from '@/components/admin/recording-hub/SettingsTab';
import { StoredRecordings } from '@/components/admin/recording-hub/RecordingsTab';
import { AudioUploadForm } from '@/components/admin/recording-hub/uploadForms';
import StatsTab from '@/components/admin/recording-hub/StatsTab';
import UnscheduledPanel from '@/components/admin/calendar/UnscheduledPanel';
import QueueTab from '@/components/admin/social/QueueTab';
import DraftFromRecordingButton from '@/components/admin/recording-hub/DraftFromRecordingButton';
import ApprovalBox from '@/components/admin/newsletter/ApprovalBox';
import IssueDetail from '@/components/admin/newsletter/IssueDetail';

beforeEach(() => {
  getJSON.mockImplementation(waiting);
  postJSON.mockImplementation(waiting);
  sendJSON.mockImplementation(waiting);
});

const draw = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

/**
 * What the question mark beside a heading says. The explanation is not on the
 * page until its question mark is pressed, so a test opens it first.
 */
function explanationOf(heading) {
  fireEvent.click(screen.getByRole('button', { name: `About ${heading}` }));
  return screen.getByRole('group', { name: `About ${heading}` });
}

/** The words are not on the page, then are in the heading's question mark. */
function movedBehind(heading, words) {
  expect(screen.queryByText(words)).not.toBeInTheDocument();
  expect(explanationOf(heading)).toHaveTextContent(words);
}

const hub = (over = {}) => ({
  items: [],
  loading: false,
  loadError: '',
  feedUrl: '',
  busyKey: '',
  reload: vi.fn(),
  retryHost: vi.fn(),
  hostOverview: { data: null, loading: false, error: '' },
  loadHostOverview: vi.fn(),
  refreshHostOverview: vi.fn(),
  episodes: [],
  episodesLoading: false,
  episodesError: '',
  connection: 'connected',
  hasRefreshToken: true,
  refreshState: null,
  markConnected: vi.fn(),
  ...over,
});

describe('Newsletter hub: what each card is, one press away', () => {
  it('Sender', () => {
    draw(<SenderCard />);
    movedBehind('Sender', /The From address on every newsletter, test send and confirmation/);
  });

  it('Sending domains, with the warning about deleting one left on the card', () => {
    draw(<ResendDomains />);
    movedBehind('Sending domains', /Open one for its DNS records, verification and tracking/);
    expect(
      screen.getByText(/Deleting a domain is done in Resend, because it stops the newsletter/)
    ).toBeInTheDocument();
  });

  it('Recent emails says what the server leaves of each address', () => {
    draw(<ResendEmails />);
    movedBehind('Recent emails', /only the first letter and the domain of each address/);
  });

  it('API logs', () => {
    draw(<ResendLogs />);
    movedBehind('API logs', /Calls made to Resend with this site's key/);
  });

  it('Published opens on a heading, with what Check Resend now does one press away', () => {
    draw(<NewsletterPublished />);
    expect(screen.getByRole('heading', { name: 'Published' })).toBeInTheDocument();
    movedBehind('Published', /Sent, scheduled and failed issues, on the shared calendar/);
    expect(screen.getByRole('group', { name: 'About Published' })).toHaveTextContent(
      /Check Resend now asks Resend for the state of every issue that is scheduled or sending/
    );
  });
});

describe('Social hub: what each card is, one press away', () => {
  it('Accounts: both cards', () => {
    draw(<AccountsTab />);
    movedBehind('Connected accounts', /Add or remove them in Publer: this hub only reads/);
    fireEvent.keyDown(document, { key: 'Escape' });
    movedBehind('Supported platforms', /The networks your connected accounts are on/);
  });

  it('Settings: both cards, with the list of where things are set left on the page', () => {
    draw(<SocialSettingsTab />);
    movedBehind('Publer connection', /The API key and workspace id live in Key Vault/);
    fireEvent.keyDown(document, { key: 'Escape' });
    movedBehind('Set elsewhere', /Nothing on this tab is stored by the hub/);
    expect(screen.getByText(/never a default of its own/)).toBeInTheDocument();
  });

  it('Published: both sections open on a heading', () => {
    draw(<PublishedTab />);
    movedBehind('Live pages', /The blogs and articles already live on hybridcloudworks.com/);
    fireEvent.keyDown(document, { key: 'Escape' });
    movedBehind('Published in Publer', /Social posts Publer has already sent/);
  });
});

describe('Link hub', () => {
  it('Settings: what the key is and what the test does, one press away', () => {
    draw(<LinkieSettingsTab />);
    movedBehind('Linkie connection', /The LINKIE_API_KEY is kept in Azure Key Vault/);
  });

  it('Push: what pressing Push adds to the profile stays on the page', () => {
    draw(<PushContent recentContent={[]} canWrite pushingId={null} posts={[]} onPush={vi.fn()} />);
    expect(
      screen.getByText('Add the public URL of a recently published page as a Linkie post.')
    ).toBeInTheDocument();
  });
});

describe('Recording hub: what each section is, one press away', () => {
  it('Stored recordings', () => {
    draw(<StoredRecordings onScriptThis={vi.fn()} scripting="" reloadKey={0} />);
    movedBehind('Stored recordings', /Transcripts kept in this site's own store/);
  });

  it('Upload audio: where the file goes stays beside the upload', () => {
    draw(<AudioUploadForm onQueued={vi.fn()} />);
    expect(screen.getByRole('heading', { name: /Upload audio/ })).toBeInTheDocument();
    expect(
      screen.getByText(/Plaud Embedded transcribes the file with speaker labels/)
    ).toBeInTheDocument();
  });

  it('Episodes', () => {
    draw(<EpisodesTab hub={hub()} />);
    movedBehind('Show episodes', /Change their details at the podcast host/);
  });

  it('Distribution', () => {
    draw(<DistributionTab hub={hub()} />);
    movedBehind('Podbean', /this tab shows what happened next, failures first/);
  });

  it('Stats: what the tab holds is one press away; the counting day stays', () => {
    draw(<StatsTab />);
    movedBehind('Podbean statistics', /Downloads, where listeners are/);
    expect(screen.getByText('Podbean counts up to yesterday.')).toBeInTheDocument();
  });

  it('Settings: Set elsewhere, with the line about where the tokens are kept left visible', () => {
    draw(<RecordingSettingsTab hub={hub()} />);
    movedBehind('Set elsewhere', /Nothing below is stored by this hub/);
    expect(screen.getByText(/Both values are stored server-side in Cosmos DB/)).toBeInTheDocument();
  });
});

describe('Calendar', () => {
  it('Waiting for a date: how to schedule is one press away', () => {
    draw(
      <UnscheduledPanel
        items={[]}
        loading={false}
        error=""
        onRetry={vi.fn()}
        onSchedule={vi.fn()}
      />
    );
    expect(screen.getByRole('heading', { name: /Waiting for a date \(0\)/ })).toBeInTheDocument();
    movedBehind('Waiting for a date', /Approved content with no publish time/);
  });
});

describe('lines kept beside the button they describe (#1951, review)', () => {
  it('Newsletter: where Send test to me sends the test', () => {
    const detail = {
      issue: { id: 'issue-2026-12-01', status: 'draft', itemCount: 1, sections: [] },
      preview: { html: '' },
      sendingEnabled: false,
    };
    draw(<IssueDetail view="review" detail={detail} busy="" onSave={vi.fn()} />);
    expect(
      screen.getByText(
        'Send test to me sends one [TEST] copy to the reply-to address in Newsletter settings.'
      )
    ).toBeInTheDocument();
  });

  it('Newsletter: who an approval sends to, and when', () => {
    const detail = {
      sendingEnabled: true,
      templateProblem: null,
      readyToSend: true,
      missingSettings: [],
      sendPlan: { sendNow: true },
    };
    draw(<ApprovalBox detail={detail} dirty={false} busy="" onApprove={vi.fn()} />);
    expect(
      screen.getByText(/Approving sends this to every confirmed subscriber/)
    ).toHaveTextContent('immediately');
  });

  it('Social: editing a post says the change goes to Publer', () => {
    const post = { id: 'p1', caption: 'Example caption', status: 'scheduled', platforms: [] };
    socialQueue = {
      publerPosts: [],
      publerNotice: '',
      localPosts: [post],
      loading: false,
      error: '',
      deletingId: null,
      pendingDelete: null,
      setPendingDelete: vi.fn(),
      editing: post,
      setEditing: vi.fn(),
      refresh: vi.fn(),
      confirmDelete: vi.fn(),
      applyEdit: vi.fn(),
    };
    draw(<QueueTab />);
    expect(
      screen.getByText('The change is pushed to Publer for every account this post went to.')
    ).toBeInTheDocument();
  });

  it('Recording: Draft with AI says a new draft is made, opened in the Editor', () => {
    draw(
      <DraftFromRecordingButton
        recording={{ id: 'rec-1', title: 'Example recording' }}
        recordLabel="Example recording"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Draft with AI from Example recording' }));
    expect(
      screen.getByText(/writes a new draft from this recording.s transcript/)
    ).toBeInTheDocument();
    expect(screen.getByText(/It opens in the Editor/)).toBeInTheDocument();
  });

  it('Recording: Also on Podbean is explained one press away', () => {
    const overview = {
      data: { episodes: [{ episodeId: 'ep-1', title: 'Example episode', transcriptId: null }] },
      loading: false,
      error: '',
    };
    draw(<DistributionTab hub={hub({ hostOverview: overview })} />);
    expect(screen.getByText('Example episode')).toBeInTheDocument();
    movedBehind('Also on Podbean', /Episodes the show has that were not sent from this hub/);
  });
});
