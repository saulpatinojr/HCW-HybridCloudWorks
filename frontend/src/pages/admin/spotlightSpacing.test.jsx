/**
 * The Spotlight group after the spacing pass (#1951): Speaking,
 * Certifications, Ambassador and Doc Vault.
 *
 * Two things are held here, card by card:
 *
 *   - An explanation that moved behind the question mark beside a heading is
 *     not on the page until that question mark is pressed, and is in its card
 *     afterwards. Each test checks the page first, then opens the card.
 *   - A line that says what a button does, or what changes the public page
 *     with no press at all, stays on the page with no press.
 *
 * Every answer is made up ("Example Program", example.com); no request leaves
 * the test.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const fetchPublicSnapshot = vi.fn();
let searchParams = '';
let pathname = '/admin/speaking';

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicSnapshot: (...args) => fetchPublicSnapshot(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(searchParams), vi.fn()],
  useLocation: () => ({ pathname, search: '' }),
  useNavigate: () => vi.fn(),
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import SourcesTab from '@/components/admin/speaking-events/SourcesTab';
import SpeakingSettingsTab from '@/components/admin/speaking-events/SettingsTab';
import SpeakingPublishingTab from '@/components/admin/speaking-events/PublishingTab';
import ApplyTab from '@/components/admin/speaking-events/ApplyTab';
import { FUTURE_EVENTS_DEFAULTS } from '@/lib/futureEventsSettings';
import CatalogTab from '@/components/admin/certifications/CatalogTab';
import FeaturedTab from '@/components/admin/certifications/FeaturedTab';
import RenewalsTab from '@/components/admin/certifications/RenewalsTab';
import CertPublishingTab from '@/components/admin/certifications/PublishingTab';
import CertSettingsTab from '@/components/admin/certifications/SettingsTab';
import CertificationsPage from './CertificationsPage';
import AmbassadorPage from './AmbassadorPage';

/** The Speaking page's settings, as its tabs are given them. */
const speakingSettings = {
  values: FUTURE_EVENTS_DEFAULTS,
  set: () => {},
  saving: false,
  problem: '',
  read: { loaded: true, error: '', pending: false },
  retry: () => {},
};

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

const read = (data) => ({
  data,
  loaded: true,
  loading: false,
  error: '',
  pending: false,
  refresh: vi.fn(),
});

beforeEach(() => {
  searchParams = '';
  pathname = '/admin/speaking';
  getJSON.mockReset().mockImplementation(() => new Promise(() => {}));
  postJSON.mockReset().mockImplementation(() => new Promise(() => {}));
  sendJSON.mockReset().mockImplementation(() => new Promise(() => {}));
  fetchPublicSnapshot.mockReset().mockResolvedValue({ generatedAt: null, items: [] });
});

describe('Speaking: what each card is, one press away', () => {
  const manualRow = { _docId: 'm1', eventName: 'Example meetup talk', date: '2099-03-07' };

  it('Sources names its stored-only list in three words, with what that means behind it', () => {
    render(
      <SourcesTab
        settings={speakingSettings}
        data={{
          sessionize: read([]),
          stored: read([manualRow]),
          rows: { mergedEvents: [], manualEntries: [manualRow] },
        }}
        editor={{ error: '', isOpen: false, openManual: vi.fn(), clearError: vi.fn() }}
        sync={{ syncing: false, sync: vi.fn(), error: '', result: null }}
      />
    );
    expect(screen.getByRole('heading', { name: 'Manual entries (1)' })).toBeInTheDocument();
    movedBehind('Manual entries', /Stored rows that no Sessionize event matches/);
  });

  it('Settings: the speaker profile, and the display rules under a short heading', () => {
    render(
      <SpeakingSettingsTab
        data={{
          sessionize: read([]),
          stored: read([]),
          rows: { mergedEvents: [], manualEntries: [] },
        }}
        settings={speakingSettings}
      />
    );
    expect(screen.getByRole('heading', { name: 'Display rules' })).toBeInTheDocument();
    movedBehind('Speaker profile', /Reused by every event/);
    movedBehind('Future Events', /saved as soon as you pick it/);
    movedBehind('Off your list', /until you put one back/);
  });

  it('Publishing keeps what Publish snapshot writes beside the button, with no press', () => {
    render(<SpeakingPublishingTab data={{ stored: read([]) }} />);
    expect(
      screen.getByText(/Publish snapshot writes the certifications and speaking events snapshots/)
    ).toBeInTheDocument();
  });

  it('Future Events opens on its heading, and the saved list explains itself one press away', async () => {
    getJSON.mockResolvedValue({
      ok: true,
      status: 'ok',
      keySet: true,
      events: [],
      saved: [
        {
          eventId: 'event-9',
          status: 'accepted',
          notes: '',
          costs: { travel: null, lodging: null, other: null },
          estimate: null,
          etag: '"n9"',
          event: { title: 'Example Community Day', startDate: '2099-03-06', endDate: '2099-03-06' },
        },
      ],
      fetchedAt: '2026-11-24T12:00:00.000Z',
      total: 0,
      truncated: false,
      topics: { count: 0, hasBio: false, from: [] },
    });
    render(
      <ApplyTab
        settings={speakingSettings}
        data={{
          sessionize: read([]),
          stored: read([]),
          rows: { mergedEvents: [], manualEntries: [] },
        }}
      />
    );
    expect(await screen.findByText(/List read/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Future Events' })).toBeInTheDocument();
    movedBehind('Future Events', /Community events with an open call for speakers/);
    movedBehind('Saved, no longer listed', /These events are not in the directory’s list any more/);
  });
});

const CERTS = [
  {
    _docId: 'cert-1',
    id: 'cert-1',
    name: 'Example Cloud Architect',
    issuer: 'Example Issuer',
    display: true,
    featured: true,
    certState: true,
    display_order: 1,
    expDate: new Date(Date.now() + 20 * 86400000).toISOString(),
  },
  {
    _docId: 'cert-2',
    id: 'cert-2',
    name: 'Example Data Engineer',
    issuer: 'Example Issuer',
    display: false,
    certState: true,
    display_order: 2,
  },
];
const certs = { loaded: true, loading: false, error: '', items: CERTS, busyIds: new Set() };
const actions = {
  onEdit: vi.fn(),
  onToggleDisplay: vi.fn(),
  onToggleFeatured: vi.fn(),
  onDelete: vi.fn(),
};

describe('Certifications: each tab opens on its heading', () => {
  it('Catalog', () => {
    render(<CatalogTab certs={certs} nowMs={Date.now()} actions={actions} onNew={vi.fn()} />);
    movedBehind('Catalog', /Every certification in the collection/);
  });

  it('Featured', () => {
    render(<FeaturedTab certs={certs} nowMs={Date.now()} actions={actions} />);
    movedBehind('Featured', /Certifications featured in Spotlight/);
  });

  it('Renewals, with what the Sunday timer changes on its own left on the page', () => {
    render(<RenewalsTab certs={certs} nowMs={Date.now()} actions={actions} />);
    expect(screen.getByTestId('reverify-line')).toHaveTextContent(
      /re-verify timer marks expired certs.*republishes the public snapshot/
    );
    movedBehind('Renewals', /Expired certifications and those expiring/);
  });

  it('Publishing, with when edits reach visitors and what the header button also publishes left on the page', async () => {
    render(<CertPublishingTab certs={certs} />);
    expect(screen.getByTestId('publish-line')).toHaveTextContent(
      /Edits reach visitors as soon as Update Cert Catalog .* runs, or when the re-verify timer changes a cert/
    );
    expect(screen.getByTestId('also-speaking')).toHaveTextContent(
      'Update Cert Catalog also refreshes the speaking-events snapshot.'
    );
    movedBehind(
      'Publishing',
      /The Certifications page reads a published snapshot, not the collection/
    );
    movedBehind('Unpublished changes', /field by public field/);
  });

  it('Settings and its two cards', () => {
    render(<CertSettingsTab certs={certs} nowMs={Date.now()} actions={actions} />);
    expect(screen.getByRole('heading', { name: 'Hidden from About (1)' })).toBeInTheDocument();
    movedBehind('Settings', /set once rather than worked through/);
    movedBehind('Image rules', /badge upload accepts/);
    movedBehind('Verification source', /What the Sunday re-verify timer can check/);
  });

  it('the Page opens on the shared header: the status line and the button stay, the sentence moves', async () => {
    pathname = '/admin/certifications';
    getJSON.mockImplementation(async (route) => {
      if (route === 'cms/certifications') return { items: [] };
      return { items: [] };
    });
    const { container } = render(<CertificationsPage />);
    expect(await screen.findByText('Cosmos DB connected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update Cert Catalog' })).toBeInTheDocument();
    expect(container.firstElementChild.className).not.toMatch(/max-w-|mx-auto/);
    movedBehind('Certifications', /Curate the certification showcase on the Certifications page/);
  });
});

const PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  provider: 'Example Vendor',
  category: 'community-expert',
  description: 'A made-up program.',
  enabled: true,
  order: 1,
  membershipStatus: 'none',
  requirements: [],
  evidenceTypes: [],
  technologies: [],
};

function mountAmbassador(tab) {
  pathname = '/admin/ambassador';
  searchParams = `tab=${tab}`;
  getJSON.mockImplementation(async (route) => {
    if (route === 'cms/ambassador/programs') return { items: [PROGRAM] };
    if (route.startsWith('cms/ambassador/readiness/')) return new Promise(() => {});
    return { items: [] };
  });
  return render(<AmbassadorPage />);
}

const panel = () => within(screen.getByRole('tabpanel'));

describe('Ambassador: each tab opens on its heading', () => {
  it('Programs, with the caution about requirements left beside the cards', async () => {
    mountAmbassador('programs');
    expect(await panel().findByTestId('program-card')).toBeInTheDocument();
    expect(screen.getByTestId('requirements-caution')).toHaveTextContent(
      /Every requirement is a starting point/
    );
    movedBehind('Programs', /The programs worth pursuing/);
  });

  it('Applications', async () => {
    mountAmbassador('applications');
    expect(await panel().findByText('No applications yet.')).toBeInTheDocument();
    movedBehind('Applications', /One application per program/);
  });

  it('Evidence', async () => {
    mountAmbassador('evidence');
    expect(await panel().findByTestId('evidence-guide')).toHaveTextContent('Needs by program');
    movedBehind('Evidence', /Everything that can be shown to a program/);
  });

  it('Settings, with what Disable does and how the states are set left on the page', async () => {
    mountAmbassador('settings');
    expect(await panel().findByRole('button', { name: /Add program/ })).toBeInTheDocument();
    expect(screen.getByTestId('settings-consequences')).toHaveTextContent(
      /Disabling a program takes it off the Programs tab.*Program state is not set by hand.*Submitted, Accepted and Denied are yours to confirm/
    );
    movedBehind('Program catalogue', /Program state is where you stand with the program/);
  });
});
