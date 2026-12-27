/**
 * The Ambassador hub page (ADR 0033 §4). What must hold: the header and five
 * tabs with Settings last; the not-provisioned state names the plan command
 * and nothing else; the Dashboard counts programs and pursuits and asks for
 * readiness; Programs starts an application; the workspace offers only the
 * allowed status moves and attaches evidence; the import picker marks what is
 * already in and posts the chosen ids; Settings disables with a PATCH.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

import AmbassadorPage from './AmbassadorPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const setSearchParams = vi.fn();
const navigate = vi.fn();
let searchParams = '';

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
const toast = vi.fn();
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('react-router', () => ({
  useSearchParams: () => [new URLSearchParams(searchParams), setSearchParams],
  useLocation: () => ({ pathname: '/admin/ambassador' }),
  useNavigate: () => navigate,
  useInRouterContext: () => true,
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const PROGRAMS = [
  {
    id: 'program-first',
    docType: 'program',
    name: 'First Program',
    provider: 'Microsoft',
    category: 'community-expert',
    description: 'Community leadership.',
    enabled: true,
    order: 1,
    applicationWindow: { opens: null, closes: null, note: 'Rolling.' },
    requirements: [
      {
        id: 'talks',
        label: 'Speaking engagements',
        description: '',
        evidenceTypes: ['speaking'],
        minCount: 2,
        weight: 3,
      },
    ],
    eligibility: ['Nominated'],
    criteria: ['Impact'],
    recommendedActivities: [],
    reminders: { daysBeforeDeadline: 14, daysBeforeRenewal: 30 },
  },
  {
    id: 'program-another',
    docType: 'program',
    name: 'Another Program',
    provider: 'GitHub',
    category: 'community-expert',
    description: 'Another.',
    enabled: false,
    order: 2,
    applicationWindow: { opens: null, closes: null, note: '' },
    requirements: [],
  },
  // Additional to the first program: shown, and startable, only while the
  // first program's membership is Active (owner request 2026-10-05).
  {
    id: 'program-lead',
    docType: 'program',
    name: 'Leadership Role',
    provider: 'Microsoft',
    category: 'community-expert',
    description: 'Leads the region.',
    enabled: true,
    order: 3,
    parentProgramId: 'program-first',
    applicationWindow: { opens: null, closes: null, note: '' },
    requirements: [],
  },
];

/** The catalogue with the first program's membership Active, which opens the program additional to it. */
const HELD = {
  state: 'active',
  startDate: '2026-01-01',
  endDate: '2027-12-31',
  renewalDate: null,
  due: '2027-12-31',
  daysLeft: 400,
  needsDates: false,
  opens: null,
};
const PROGRAMS_FIRST_ACTIVE = PROGRAMS.map((p) =>
  p.id === 'program-first' ? { ...p, membershipStatus: 'active', membership: HELD } : p
);

/** What the API answers beside an application: its mode, and the moves the owner may make. */
const lifecycleOf = (extra = {}) => ({
  model: 2,
  mode: 'application',
  frozen: false,
  submittedAt: null,
  completion: null,
  moves: [],
  corrections: [],
  canStartNew: false,
  startNewOpens: null,
  ...extra,
});

const inDays = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const APPLICATIONS = [
  {
    id: 'application-1',
    docType: 'application',
    programId: 'program-first',
    title: 'First Program 2026',
    status: 'preparing',
    submissionDeadline: inDays(60),
    evidenceIds: [],
    responses: [],
    files: [],
    links: [],
    history: [
      {
        at: '2026-10-01T10:00:00.000Z',
        by: 'owner',
        from: null,
        to: 'interested',
        note: 'Created',
      },
    ],
    private: true,
    createdAt: '2026-10-01T10:00:00.000Z',
    updatedAt: '2026-10-02T10:00:00.000Z',
    // An open application: the platform worked out Preparing from 38%.
    lifecycle: lifecycleOf({
      completion: { percent: 38, evidence: 50, answers: 25, answered: 1, questions: 4 },
      moves: ['submitted'],
    }),
  },
];

const EVIDENCE = [
  {
    id: 'evidence-1',
    docType: 'evidence',
    title: 'KCDC talk',
    date: '2026-08-14',
    sourceModule: 'speaking',
    // The talk this row was imported from: the import picker marks it as already in.
    sourceId: 'event-1',
    programIds: [],
    verificationStatus: 'unverified',
  },
];

const READINESS = {
  programId: 'program-first',
  score: 0,
  explanation:
    'Score is the weight of met requirements (0) over the total weight (3), as a percentage. Acceptance is decided by the program.',
  requirements: [
    {
      id: 'talks',
      label: 'Speaking engagements',
      minCount: 2,
      weight: 3,
      count: 1,
      met: false,
      items: [],
    },
  ],
  missing: [{ id: 'talks', label: 'Speaking engagements', shortfall: 1 }],
  expiring: [],
};

const routes =
  (over = {}) =>
  async (route) => {
    const table = {
      'cms/ambassador/programs': { items: PROGRAMS },
      'cms/ambassador/applications': { items: APPLICATIONS },
      'cms/ambassador/evidence': { items: EVIDENCE },
      'cms/ambassador/readiness/program-first': { readiness: READINESS },
      // The Pipeline pieces a program started (#1886): none unless a test says so.
      'cms/content': { success: true, items: [] },
      // The shared record picker's route (#1951): the talks the import dialog lists.
      'cms/records/speaking': {
        success: true,
        rows: [
          { id: 'event-2', title: 'Meetup talk', date: '2026-09-01', url: null, technology: '' },
          { id: 'event-1', title: 'KCDC talk', date: '2026-08-14', url: null, technology: '' },
        ],
        total: 2,
        technologies: [],
      },
      ...over,
    };
    if (route in table) return table[route];
    if (route.split('?')[0] in table) return table[route.split('?')[0]];
    throw new Error(`unexpected route ${route}`);
  };

const hubTabs = () => within(screen.getByRole('tablist', { name: 'Ambassador' }));
const panel = () => within(screen.getByRole('tabpanel'));

beforeEach(() => {
  searchParams = '';
  setSearchParams.mockReset();
  navigate.mockReset();
  toast.mockReset();
  getJSON.mockReset().mockImplementation(routes());
  postJSON
    .mockReset()
    .mockResolvedValue({ success: true, id: 'application-new', item: { id: 'application-new' } });
  sendJSON.mockReset().mockResolvedValue({ success: true, item: {} });
});

describe('header, tabs and the not-provisioned state', () => {
  it('names the hub, explains the goal in its help, and offers five tabs with Settings last', () => {
    render(<AmbassadorPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Ambassador' })).toBeInTheDocument();
    expect(
      hubTabs()
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual(['Dashboard', 'Programs', 'Applications', 'Evidence', 'Settings']);
    fireEvent.click(screen.getByRole('button', { name: /How this works/ }));
    expect(screen.getByText(/leads to a credible application/)).toBeInTheDocument();
  });

  it('shows the plan command, and nothing else, when the API says NOT_PROVISIONED', async () => {
    getJSON.mockImplementation(async () => {
      const error = new Error('Run terraform apply for the ambassador container');
      error.status = 503;
      error.code = 'NOT_PROVISIONED';
      throw error;
    });
    render(<AmbassadorPage />);
    expect(await screen.findByText(/not provisioned yet/)).toBeInTheDocument();
    expect(screen.getByText('terraform -chdir=infra plan')).toBeInTheDocument();
    expect(screen.queryByText(/Failed to load/)).not.toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Ambassador' })).toBeInTheDocument();
  });
});

describe('Dashboard', () => {
  it('links what is coming up to the record it names: a deadline to its application, a window to its program', async () => {
    const windowed = PROGRAMS.map((p) =>
      p.id === 'program-first'
        ? { ...p, applicationWindow: { opens: inDays(10), closes: null, note: '' } }
        : p
    );
    getJSON.mockImplementation(routes({ 'cms/ambassador/programs': { items: windowed } }));
    render(<AmbassadorPage />);
    const deadline = await panel().findByRole('link', { name: /submission deadline/ });
    expect(deadline).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=applications&application=application-1'
    );
    const opens = panel().getByRole('link', { name: /window opens/ });
    expect(opens).toHaveAttribute('href', '/admin/ambassador?tab=programs&program=program-first');
    fireEvent.click(opens);
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'programs', program: 'program-first' });
    // Evidence on file opens its own row on the Evidence tab.
    const [row] = panel().getAllByRole('link', { name: 'KCDC talk' });
    expect(row).toHaveAttribute('href', '/admin/ambassador?tab=evidence&evidence=evidence-1');
    fireEvent.click(row);
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'evidence', evidence: 'evidence-1' });
  });

  it('counts programs and pursuits, asks for readiness per pursued program, and lists what to do next', async () => {
    render(<AmbassadorPage />);
    const overview = within(await screen.findByRole('group', { name: 'Overview' }));
    expect(overview.getByText('Programs').nextSibling.textContent).toBe('1');
    expect(overview.getByText('Pursued').nextSibling.textContent).toBe('1');
    expect(await panel().findByText(/1 more speaking engagements needed/)).toBeInTheDocument();
    expect(getJSON).toHaveBeenCalledWith('cms/ambassador/readiness/program-first');
    expect(panel().getByText(/submission deadline/)).toBeInTheDocument();
  });
});

describe('Programs', () => {
  it('lists the programs on offer, never a disabled one, and opens the application a program has', async () => {
    searchParams = 'tab=programs';
    render(<AmbassadorPage />);
    const cards = await panel().findAllByTestId('program-card');
    // A disabled program is kept on Settings and is not a card here. The
    // program additional to the first program is not a card while that
    // membership is not held.
    expect(cards).toHaveLength(1);
    expect(panel().queryByText('Another Program')).not.toBeInTheDocument();
    expect(panel().queryByText('Disabled')).not.toBeInTheDocument();
    expect(panel().queryByText('Leadership Role')).not.toBeInTheDocument();
    expect(panel().getByTestId('additional-programs')).toHaveTextContent(
      'Additional requirements — Leadership Role — open when this membership is Active.'
    );
    expect(panel().getByText('Showing 1 of 1 programs.')).toBeInTheDocument();
    const first = within(cards.find((c) => c.textContent.includes('First Program')));
    expect(first.getByText(/application preparing, 38%/)).toBeInTheDocument();
    // It has its one application, so the card opens that and starts none.
    fireEvent.click(first.getByRole('button', { name: /Open application/ }));
    expect(setSearchParams).toHaveBeenCalledWith({
      tab: 'applications',
      application: 'application-1',
    });
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('starts an application for a program that has none', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [] } }));
    render(<AmbassadorPage />);
    const cards = await panel().findAllByTestId('program-card');
    const first = within(cards.find((c) => c.textContent.includes('First Program')));
    await act(async () => {
      fireEvent.click(first.getByRole('button', { name: /Start application/ }));
    });
    expect(postJSON).toHaveBeenCalledWith('cms/ambassador/applications', {
      programId: 'program-first',
    });
    await waitFor(() =>
      expect(setSearchParams).toHaveBeenCalledWith({
        tab: 'applications',
        application: 'application-new',
      })
    );
  });

  it('opens the one application when another tab started it first', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [] } }));
    postJSON.mockRejectedValue(
      Object.assign(new Error('First Program already has an application.'), {
        status: 409,
        code: 'APPLICATION_EXISTS',
        applicationId: 'application-1',
      })
    );
    render(<AmbassadorPage />);
    const cards = await panel().findAllByTestId('program-card');
    fireEvent.click(within(cards[0]).getByRole('button', { name: /Start application/ }));
    await waitFor(() =>
      expect(setSearchParams).toHaveBeenCalledWith({
        tab: 'applications',
        application: 'application-1',
      })
    );
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('shows the program additional to the first program as its own card once its membership is Active', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/programs': { items: PROGRAMS_FIRST_ACTIVE } })
    );
    render(<AmbassadorPage />);
    const cards = await panel().findAllByTestId('program-card');
    // The additional program follows its parent; the disabled one is not listed.
    const names = ['First Program', 'Leadership Role'];
    expect(cards.map((c) => names.find((n) => c.textContent.startsWith(n)))).toEqual(names);
    expect(within(cards[0]).getByTestId('program-membership-line')).toHaveTextContent(
      'Held since 2026-01-01, until 2027-12-31.'
    );
    const lead = within(cards[1]);
    expect(lead.getByText(/additional to First Program/)).toBeInTheDocument();
    expect(panel().getByTestId('additional-programs')).toHaveTextContent(
      'Additional requirements open: Leadership Role.'
    );
    await act(async () => {
      fireEvent.click(lead.getByRole('button', { name: /Start application/ }));
    });
    expect(postJSON).toHaveBeenCalledWith('cms/ambassador/applications', {
      programId: 'program-lead',
    });
  });

  it("makes a card's name a link to its application, and to its details when it has none", async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/programs': { items: PROGRAMS_FIRST_ACTIVE } })
    );
    render(<AmbassadorPage />);
    const first = await panel().findByRole('link', { name: 'First Program' });
    // A real address, so it can be opened in a new tab; a click stays on the page.
    expect(first).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=applications&application=application-1'
    );
    fireEvent.click(first);
    expect(setSearchParams).toHaveBeenCalledWith({
      tab: 'applications',
      application: 'application-1',
    });
    expect(panel().getByRole('link', { name: 'Leadership Role' })).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=programs&program=program-lead'
    );
  });

  it('filters and sorts the cards from the bar above them', async () => {
    searchParams = 'tab=programs';
    const extra = {
      ...PROGRAMS[0],
      id: 'program-extra',
      name: 'A Third Program',
      provider: 'Docker',
      order: 4,
    };
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/programs': { items: [...PROGRAMS_FIRST_ACTIVE, extra] } })
    );
    render(<AmbassadorPage />);
    const names = async () =>
      (await panel().findAllByTestId('program-card')).map(
        (card) => card.querySelector('a').textContent
      );
    expect(await names()).toEqual(['First Program', 'Leadership Role', 'A Third Program']);

    fireEvent.change(panel().getByLabelText('Sort by'), { target: { value: 'name' } });
    expect(await names()).toEqual(['A Third Program', 'First Program', 'Leadership Role']);

    // A filter offers only what some listed program has.
    const state = panel().getByLabelText('Program state');
    expect(
      within(state)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['All', 'Active', 'Not a member']);
    fireEvent.change(state, { target: { value: 'active' } });
    expect(await names()).toEqual(['First Program']);
    expect(panel().getByText(/Showing 1 of 3 programs\./)).toBeInTheDocument();

    fireEvent.click(panel().getByRole('button', { name: 'Clear filters' }));
    fireEvent.change(panel().getByLabelText('Application state'), { target: { value: 'none' } });
    expect(await names()).toEqual(['A Third Program', 'Leadership Role']);
    fireEvent.change(panel().getByLabelText('Provider'), { target: { value: 'Docker' } });
    expect(await names()).toEqual(['A Third Program']);
  });
});

// A held membership whose program asks for regular contributions each quarter.
const today = new Date();
const pad = (v) => String(v).padStart(2, '0');
const day = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
const quarter = `Q${Math.floor(today.getMonth() / 3) + 1} ${today.getFullYear()}`;
const UPKEEP_PROGRAM = {
  id: 'program-example',
  docType: 'program',
  name: 'Example Program',
  provider: 'Example',
  category: 'developer-advocacy',
  description: 'Ambassadors.',
  enabled: true,
  order: 4,
  membershipStatus: 'active',
  applicationWindow: { opens: null, closes: null, note: 'Rolling applications.' },
  requirements: [],
  upkeep: { period: 'quarter', minCount: 2, evidenceTypes: [], note: 'Log each piece.' },
  contributionTrackerUrl: 'https://example.com/tracker',
};
const FILED = [
  { ...EVIDENCE[0], id: 'evidence-gk-1', date: day, programIds: ['program-example'] },
  // General evidence is not filed under the program, so it is not counted.
  { ...EVIDENCE[0], id: 'evidence-general', date: day, programIds: [] },
];

describe('Programs: a held membership’s activity requirement (2026-10-11)', () => {
  it('shows this quarter’s count and the tracker on a held membership’s card, and the rule in its details', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      routes({
        'cms/ambassador/programs': { items: [...PROGRAMS, UPKEEP_PROGRAM] },
        'cms/ambassador/evidence': { items: FILED },
        'cms/ambassador/readiness/program-example': {
          readiness: { ...READINESS, programId: 'program-example', requirements: [], missing: [] },
        },
      })
    );
    render(<AmbassadorPage />);
    const line = await panel().findByTestId('program-upkeep');
    expect(line).toHaveTextContent(`${quarter}: contributions filed here, 1 of 2`);
    expect(within(line).getByRole('link', { name: /Contribution tracker/ })).toHaveAttribute(
      'href',
      'https://example.com/tracker'
    );
    const card = panel()
      .getAllByTestId('program-card')
      .find((c) => c.textContent.startsWith('Example Program'));
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: 'Details' }));
    });
    const details = await screen.findByTestId('program-upkeep-details');
    expect(details).toHaveTextContent('Contributions every quarter, at least 2. Log each piece.');
    expect(details).toHaveTextContent(`${quarter}: contributions filed under this program, 1 of 2`);
  });

  it('shows no count on a program that is not held', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      routes({
        'cms/ambassador/programs': {
          items: [...PROGRAMS, { ...UPKEEP_PROGRAM, membershipStatus: 'none' }],
        },
        'cms/ambassador/evidence': { items: FILED },
      })
    );
    render(<AmbassadorPage />);
    await panel().findAllByTestId('program-card');
    expect(panel().queryByTestId('program-upkeep')).not.toBeInTheDocument();
  });
});

describe('Programs: into the Pipeline and back (#1886)', () => {
  const LIVE_PIECE = {
    id: 'content-live',
    Title: 'Reading a busy commit graph',
    contentStatus: 'published',
    Live: true,
    originRef: { page: 'ambassador', id: 'program-example', part: null, label: 'Example Program' },
  };
  const DRAFT_PIECE = {
    id: 'content-draft',
    Title: 'Merge conflicts, calmly',
    contentStatus: 'drafting',
    Live: false,
    originRef: LIVE_PIECE.originRef,
  };
  const upkeepRoutes = (over = {}) =>
    routes({
      'cms/ambassador/programs': { items: [...PROGRAMS, UPKEEP_PROGRAM] },
      'cms/ambassador/evidence': { items: FILED },
      'cms/ambassador/readiness/program-example': {
        readiness: { ...READINESS, programId: 'program-example', requirements: [], missing: [] },
      },
      ...over,
    });
  const exampleCard = () =>
    panel()
      .getAllByTestId('program-card')
      .find((c) => c.textContent.startsWith('Example Program'));

  it('starts a draft for a held program from its card, tagged to the program, and opens it on Drafts', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(upkeepRoutes());
    postJSON.mockResolvedValue({ ok: true, draft: { id: 'draft-1' } });
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: /Draft a piece/ }));
    });
    fireEvent.change(screen.getByLabelText('Working title'), {
      target: { value: 'Reading a busy commit graph' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    });
    expect(postJSON).toHaveBeenCalledWith('cms/drafts', {
      fields: { title: 'Reading a busy commit graph', tags: [] },
      originRef: { page: 'ambassador', id: 'program-example' },
    });
    expect(navigate).toHaveBeenCalledWith('/admin/drafts?draft=draft-1');
  });

  it('offers the draft button on a held program with no activity rule too (review of #1891)', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({
        'cms/ambassador/programs': {
          items: [...PROGRAMS, { ...UPKEEP_PROGRAM, upkeep: null }],
        },
      })
    );
    render(<AmbassadorPage />);
    await panel().findAllByTestId('program-card');
    expect(
      within(exampleCard()).getByRole('button', { name: /Draft a piece/ })
    ).toBeInTheDocument();
  });

  it('offers no draft button on a program that is not held', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({
        'cms/ambassador/programs': {
          items: [...PROGRAMS, { ...UPKEEP_PROGRAM, membershipStatus: 'none' }],
        },
      })
    );
    render(<AmbassadorPage />);
    await panel().findAllByTestId('program-card');
    expect(
      within(exampleCard()).queryByRole('button', { name: /Draft a piece/ })
    ).not.toBeInTheDocument();
  });

  it('lists the program’s pieces with their stage, and files a live one as evidence once', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({ 'cms/content': { success: true, items: [LIVE_PIECE, DRAFT_PIECE] } })
    );
    // The route's real answer: the created rows, the existing ids, the missing ids.
    postJSON.mockResolvedValue({
      success: true,
      created: [{ id: 'evidence-import-x', sourceId: 'content-live' }],
      existing: [],
      missing: [],
    });
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: 'Details' }));
    });
    const pipeline = await screen.findByTestId('program-pipeline');
    await within(pipeline).findByText('Reading a busy commit graph');
    expect(getJSON).toHaveBeenCalledWith(
      'cms/content?originPage=ambassador&originId=program-example&sort=updatedAt&limit=500'
    );
    expect(within(pipeline).getByText('Merge conflicts, calmly')).toBeInTheDocument();
    // Only the live piece can be filed; the draft is still in the Pipeline.
    const fileButtons = within(pipeline).getAllByRole('button', { name: /File as evidence/ });
    expect(fileButtons).toHaveLength(1);
    await act(async () => {
      fireEvent.click(fileButtons[0]);
    });
    expect(postJSON).toHaveBeenCalledWith('cms/ambassador/evidence/import', {
      sourceModule: 'content',
      ids: ['content-live'],
      programIds: ['program-example'],
    });
  });

  it('says "filed" only when the import filed this piece, and "not filed" when it was no longer live', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({ 'cms/content': { success: true, items: [LIVE_PIECE] } })
    );
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: 'Details' }));
    });
    const pipeline = await screen.findByTestId('program-pipeline');
    const fileButton = await within(pipeline).findByRole('button', { name: /File as evidence/ });

    postJSON.mockResolvedValueOnce({
      success: true,
      created: [],
      existing: [],
      missing: ['content-live'],
    });
    await act(async () => {
      fireEvent.click(fileButton);
    });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Not filed' }));
    expect(toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Filed as evidence for Example Program' })
    );

    postJSON.mockResolvedValueOnce({
      success: true,
      created: [{ id: 'evidence-import-z', sourceId: 'content-live' }],
      existing: [],
      missing: [],
    });
    await act(async () => {
      fireEvent.click(within(pipeline).getByRole('button', { name: /File as evidence/ }));
    });
    expect(toast).toHaveBeenCalledWith({ title: 'Filed as evidence for Example Program' });
  });

  it('marks a live piece already filed instead of offering it again', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({
        'cms/content': { success: true, items: [LIVE_PIECE] },
        'cms/ambassador/evidence': {
          items: [
            ...FILED,
            {
              id: 'evidence-import-x',
              title: LIVE_PIECE.Title,
              date: '2026-11-20',
              sourceModule: 'content',
              sourceId: 'content-live',
              programIds: ['program-example'],
            },
          ],
        },
      })
    );
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: 'Details' }));
    });
    const pipeline = await screen.findByTestId('program-pipeline');
    await within(pipeline).findByText('Filed as evidence');
    expect(
      within(pipeline).queryByRole('button', { name: /File as evidence/ })
    ).not.toBeInTheDocument();
  });

  it('points a piece filed under another program to Evidence instead of offering a filing that would change nothing', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(
      upkeepRoutes({
        'cms/content': { success: true, items: [LIVE_PIECE] },
        'cms/ambassador/evidence': {
          items: [
            ...FILED,
            {
              id: 'evidence-import-y',
              title: LIVE_PIECE.Title,
              date: '2026-11-20',
              sourceModule: 'content',
              sourceId: 'content-live',
              programIds: [],
            },
          ],
        },
      })
    );
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: 'Details' }));
    });
    const pipeline = await screen.findByTestId('program-pipeline');
    const link = await within(pipeline).findByRole('link', { name: /not under this program/ });
    expect(link).toHaveAttribute('href', '/admin/ambassador?tab=evidence');
    expect(
      within(pipeline).queryByRole('button', { name: /File as evidence/ })
    ).not.toBeInTheDocument();
  });

  it('offers filing for a piece marked live the older way, as the import accepts it (review of #1891)', async () => {
    searchParams = 'tab=programs&program=program-example';
    getJSON.mockImplementation(
      upkeepRoutes({
        'cms/content': {
          success: true,
          items: [{ ...LIVE_PIECE, Live: undefined, contentStatus: 'approved', Status: 'Live' }],
        },
      })
    );
    render(<AmbassadorPage />);
    const pipeline = await screen.findByTestId('program-pipeline');
    expect(
      await within(pipeline).findByRole('button', { name: /File as evidence/ })
    ).toBeInTheDocument();
  });

  it('writes the open program into the address, and takes it out on close (review of #1891)', async () => {
    searchParams = 'tab=programs';
    getJSON.mockImplementation(upkeepRoutes());
    render(<AmbassadorPage />);
    await panel().findByTestId('program-upkeep');
    await act(async () => {
      fireEvent.click(within(exampleCard()).getByRole('button', { name: 'Details' }));
    });
    const opened = setSearchParams.mock.calls.at(-1)[0](new URLSearchParams('tab=programs'));
    expect(opened.get('program')).toBe('program-example');
    await act(async () => {
      fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    });
    const closed = setSearchParams.mock.calls.at(-1)[0](
      new URLSearchParams('tab=programs&program=program-example')
    );
    expect(closed.get('program')).toBeNull();
    expect(closed.get('tab')).toBe('programs');
  });

  it('says so when a link names a program no longer in the catalogue', async () => {
    searchParams = 'tab=programs&program=program-gone';
    window.history.pushState({}, '', '/admin/ambassador?tab=programs&program=program-gone');
    getJSON.mockImplementation(upkeepRoutes());
    try {
      render(<AmbassadorPage />);
      expect(
        await panel().findByText('The program that link names is no longer in the catalogue.')
      ).toBeInTheDocument();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('opens a program’s details from a Pipeline chip’s link (?program=)', async () => {
    searchParams = 'tab=programs&program=program-example';
    window.history.pushState({}, '', '/admin/ambassador?tab=programs&program=program-example');
    getJSON.mockImplementation(upkeepRoutes());
    try {
      render(<AmbassadorPage />);
      expect(await screen.findByTestId('program-pipeline')).toBeInTheDocument();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });
});

describe('Applications', () => {
  it('shows the completion the state follows, attaches evidence from the checklist, and confirms the application as submitted', async () => {
    searchParams = 'tab=applications&application=application-1';
    render(<AmbassadorPage />);
    const workspace = within(await screen.findByTestId('application-workspace'));
    // Interested, Preparing and Ready are the platform's: there is no state to pick.
    expect(workspace.queryByLabelText('Move to')).not.toBeInTheDocument();
    expect(workspace.getByTestId('application-completion')).toHaveTextContent(
      '38% complete: evidence 50%, answers 25% (1 of 4). The state follows this number: Preparing from 25%, Ready from 90%.'
    );

    await act(async () => {
      fireEvent.click(await workspace.findByLabelText(/KCDC talk/));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      evidenceIds: ['evidence-1'],
    });

    fireEvent.click(workspace.getByRole('button', { name: 'Confirm submitted' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/frozen as it stands/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Confirm submitted' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      status: 'submitted',
    });
    expect(workspace.getByText(/— Created/)).toBeInTheDocument(); // the history row
  });

  it('freezes a submitted application and records Accepted with its dates', async () => {
    searchParams = 'tab=applications&application=application-1';
    const submitted = {
      ...APPLICATIONS[0],
      status: 'submitted',
      submittedAt: '2026-12-01T09:30:00.000Z',
      lifecycle: lifecycleOf({
        frozen: true,
        submittedAt: '2026-12-01T09:30:00.000Z',
        moves: ['preparing', 'accepted', 'denied'],
      }),
    };
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [submitted] } }));
    render(<AmbassadorPage />);
    const workspace = within(await screen.findByTestId('application-workspace'));
    expect(workspace.getByTestId('state-controls')).toHaveTextContent(
      'Submitted and frozen on 2026-12-01 09:30 UTC. Nothing here can change except the state.'
    );
    // The boxes and ticks are switched off while it is frozen.
    expect(await workspace.findByLabelText(/KCDC talk/)).toBeDisabled();
    expect(workspace.queryByRole('button', { name: 'Confirm submitted' })).not.toBeInTheDocument();

    fireEvent.click(workspace.getByRole('button', { name: 'Accepted…' }));
    const dialog = within(await screen.findByRole('dialog'));
    const record = dialog.getByRole('button', { name: 'Record Accepted' });
    // The start and end dates are required; the renewal date is not.
    expect(record).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Start date'), { target: { value: '2027-01-01' } });
    fireEvent.change(dialog.getByLabelText('End date'), { target: { value: '2027-12-31' } });
    await act(async () => {
      fireEvent.click(record);
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      status: 'accepted',
      startDate: '2027-01-01',
      expirationDate: '2027-12-31',
      statusNote: '',
    });
  });

  it('opens an accepted record as a profile repository, and starts a new application in it', async () => {
    searchParams = 'tab=applications&application=application-1';
    const accepted = {
      ...APPLICATIONS[0],
      status: 'accepted',
      startDate: '2026-01-01',
      expirationDate: '2026-12-31',
      pastCycles: [],
      lifecycle: lifecycleOf({
        mode: 'profile',
        corrections: ['submitted', 'denied'],
        canStartNew: true,
      }),
    };
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [accepted] } }));
    render(<AmbassadorPage />);
    const workspace = within(await screen.findByTestId('application-workspace'));
    expect(workspace.getByTestId('state-controls')).toHaveTextContent(
      'Profile repository. This record is not an application to submit'
    );
    // A vault for dates and documents: no checklist, no responses, no percentage.
    expect(
      within(workspace.getByRole('tablist', { name: 'Application sections' }))
        .getAllByRole('tab')
        .map((tab) => tab.textContent)
    ).toEqual(['Documents', 'Dates and notes', 'History', 'Past applications']);
    expect(workspace.queryByTestId('application-completion')).not.toBeInTheDocument();

    fireEvent.click(workspace.getByRole('button', { name: 'Start a new application' }));
    const dialog = within(await screen.findByRole('dialog'));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Start a new application' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      newCycle: true,
    });
  });

  it('offers no state change against a server that does not work the states out yet', async () => {
    searchParams = 'tab=applications&application=application-1';
    const older = { ...APPLICATIONS[0], status: 'under_review', lifecycle: undefined };
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [older] } }));
    render(<AmbassadorPage />);
    const workspace = within(await screen.findByTestId('application-workspace'));
    expect(workspace.getByTestId('state-waiting')).toHaveTextContent(
      'The state can be changed here once the server is updated.'
    );
    // The earlier state is shown as the nearest current one.
    expect(workspace.getByText('Submitted')).toBeInTheDocument();
    expect(workspace.queryByRole('button', { name: 'Confirm submitted' })).not.toBeInTheDocument();
  });
});

describe('One application per program', () => {
  const SECOND = {
    ...APPLICATIONS[0],
    id: 'application-2',
    title: 'Second try',
    status: 'interested',
    evidenceIds: ['evidence-1'],
    links: [{ label: 'Form', url: 'https://example.com/form' }],
    updatedAt: '2026-10-01T10:00:00.000Z',
  };

  it('offers only the programs that have none', async () => {
    searchParams = 'tab=applications';
    render(<AmbassadorPage />);
    const select = await panel().findByLabelText('Program', {
      selector: '#start-application-program',
    });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Choose a program…', 'Leadership Role']);
  });

  it('merges two into the one kept, saving before it deletes', async () => {
    searchParams = 'tab=applications';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/applications': { items: [SECOND, APPLICATIONS[0]] } })
    );
    render(<AmbassadorPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Merge into one' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText(/First Program 2026/).checked).toBe(true);
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Merge and delete the others' }));
    });
    expect(sendJSON.mock.calls.map(([route, method]) => `${method} ${route}`)).toEqual([
      'PATCH cms/ambassador/applications/application-1',
      'DELETE cms/ambassador/applications/application-2',
    ]);
    expect(sendJSON.mock.calls[0][2]).toMatchObject({
      evidenceIds: ['evidence-1'],
      links: SECOND.links,
    });
  });

  it('deletes nothing when the merged application could not be saved', async () => {
    searchParams = 'tab=applications';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/applications': { items: [SECOND, APPLICATIONS[0]] } })
    );
    sendJSON.mockRejectedValue(new Error('refused'));
    render(<AmbassadorPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Merge into one' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Merge and delete the others' }));
    });
    expect(sendJSON).toHaveBeenCalledTimes(1);
  });

  it('does not merge while one of them has text that is not saved', async () => {
    searchParams = 'tab=applications&application=application-2';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/applications': { items: [SECOND, APPLICATIONS[0]] } })
    );
    render(<AmbassadorPage />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Notes', hidden: true }), {
      target: { value: 'Not saved yet' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'All applications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Merge into one' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('alert')).toHaveTextContent(/"Second try" and save or discard/);
    expect(dialog.getByRole('button', { name: 'Merge and delete the others' })).toBeDisabled();
  });

  it('merges nothing when one was changed elsewhere since the page read it', async () => {
    searchParams = 'tab=applications';
    let items = [SECOND, APPLICATIONS[0]];
    getJSON.mockImplementation((route) =>
      routes({ 'cms/ambassador/applications': { items } })(route)
    );
    render(<AmbassadorPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Merge into one' }));
    items = [{ ...SECOND, notes: 'Added on the phone' }, APPLICATIONS[0]];
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Merge and delete the others' }));
    });
    expect(sendJSON).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Nothing was merged' }));
  });

  it('keeps what is typed when the window is left for the list and opened again', async () => {
    searchParams = 'tab=applications&application=application-1';
    render(<AmbassadorPage />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Notes', hidden: true }), {
      target: { value: 'Half a thought' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'All applications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
    expect((await screen.findByRole('textbox', { name: 'Notes', hidden: true })).value).toBe(
      'Half a thought'
    );
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });
});

describe('Evidence', () => {
  it('imports from Speaking through a picker that marks what is already in', async () => {
    searchParams = 'tab=evidence';
    postJSON.mockResolvedValue({
      success: true,
      created: [{ id: 'evidence-2' }],
      existing: [],
      missing: [],
    });
    render(<AmbassadorPage />);
    await panel().findAllByTestId('evidence-card');
    fireEvent.click(panel().getByRole('button', { name: /Import from Speaking/ }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(await dialog.findByText('1 available · 1 already imported')).toBeInTheDocument();
    // The list comes from the shared record picker's route; what is already
    // in comes from the evidence on the page, so no second request asks for it.
    expect(getJSON).toHaveBeenCalledWith('cms/records/speaking?limit=200');
    expect(getJSON).not.toHaveBeenCalledWith(expect.stringContaining('evidence/sources'));
    expect(dialog.getByLabelText(/KCDC talk/)).toBeDisabled();
    fireEvent.click(dialog.getByLabelText(/Meetup talk/));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: /Import 1 item/ }));
    });
    expect(postJSON).toHaveBeenCalledWith('cms/ambassador/evidence/import', {
      sourceModule: 'speaking',
      ids: ['event-2'],
      programIds: [],
    });
    // The page says what the import did, as the file import does.
    expect(toast).toHaveBeenCalledWith({ title: 'Import finished', description: '1 recorded' });
  });

  it('says how many chosen records were skipped because they were already recorded', async () => {
    searchParams = 'tab=evidence';
    // Recorded somewhere else since this page was opened: the page still
    // shows the talk as available, and the API skips it.
    postJSON.mockResolvedValue({
      success: true,
      created: [],
      existing: ['evidence-9'],
      missing: [],
    });
    render(<AmbassadorPage />);
    await panel().findAllByTestId('evidence-card');
    fireEvent.click(panel().getByRole('button', { name: /Import from Speaking/ }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByLabelText(/Meetup talk/));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: /Import 1 item/ }));
    });
    expect(toast).toHaveBeenCalledWith({
      title: 'Import finished',
      description: '0 recorded · 1 skipped, already recorded',
    });
  });
});

describe('Settings', () => {
  it('is last, and disables a program with a PATCH rather than a delete', async () => {
    searchParams = 'tab=settings';
    render(<AmbassadorPage />);
    const row = (await panel().findByText('First Program')).closest('tr');
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: 'Disable' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/programs/program-first', 'PATCH', {
      enabled: false,
    });
    expect(sendJSON).not.toHaveBeenCalledWith(expect.anything(), 'DELETE');
  });

  it('shows the program state without a control, and offers only the moves the application allows', async () => {
    searchParams = 'tab=settings';
    getJSON.mockImplementation(
      routes({ 'cms/ambassador/programs': { items: PROGRAMS_FIRST_ACTIVE } })
    );
    render(<AmbassadorPage />);
    const row = (await panel().findByText('First Program')).closest('tr');
    // The platform works the program state out: it is read here, never set.
    expect(within(row).queryByLabelText('Membership status for First Program')).toBeNull();
    expect(within(row).getByTestId('program-state')).toHaveTextContent('Activeuntil 2027-12-31');

    const state = within(row).getByLabelText('Application state for First Program');
    expect(state).toHaveValue('preparing');
    // Interested, Preparing and Ready follow the completion; only Submitted can be chosen.
    expect(
      within(state)
        .getAllByRole('option')
        .filter((option) => !option.disabled)
        .map((option) => option.textContent)
    ).toEqual(['Preparing', 'Submitted']);
    // Submitted freezes the application, so it is asked first, as on the application's own page.
    fireEvent.change(state, { target: { value: 'submitted' } });
    expect(sendJSON).not.toHaveBeenCalled();
    const asked = within(await screen.findByRole('dialog'));
    expect(asked.getByText(/frozen as it stands/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(asked.getByRole('button', { name: 'Confirm submitted' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      status: 'submitted',
      statusNote: 'Set from Settings',
    });
    // A program with no application has no state to set; it is started on the Programs tab.
    const another = (await panel().findByText('Another Program')).closest('tr');
    expect(within(another).getByText('No application')).toBeInTheDocument();
    expect(within(another).queryByLabelText('Application state for Another Program')).toBeNull();
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('records a decision with its dates, and marks a correction as one', async () => {
    searchParams = 'tab=settings';
    const denied = {
      ...APPLICATIONS[0],
      status: 'denied',
      expirationDate: '2027-03-01',
      lifecycle: lifecycleOf({ mode: 'profile', corrections: ['submitted', 'accepted'] }),
    };
    getJSON.mockImplementation(routes({ 'cms/ambassador/applications': { items: [denied] } }));
    render(<AmbassadorPage />);
    const row = (await panel().findByText('First Program')).closest('tr');
    fireEvent.change(within(row).getByLabelText('Application state for First Program'), {
      target: { value: 'accepted' },
    });
    const dialog = within(await screen.findByRole('dialog'));
    // The end date already recorded is offered, and can be changed.
    expect(dialog.getByLabelText('End date')).toHaveValue('2027-03-01');
    // An end date before the start date is refused, in words.
    fireEvent.change(dialog.getByLabelText('Start date'), { target: { value: '2027-06-01' } });
    expect(dialog.getByRole('alert')).toHaveTextContent('The end date is before the start date.');
    expect(dialog.getByRole('button', { name: 'Record Accepted' })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Start date'), { target: { value: '2027-01-01' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Record Accepted' }));
    });
    expect(sendJSON).toHaveBeenCalledWith('cms/ambassador/applications/application-1', 'PATCH', {
      status: 'accepted',
      startDate: '2027-01-01',
      expirationDate: '2027-03-01',
      statusNote: '',
      statusOverride: true,
    });
  });

  it("opens a program's application from its name, or its details when it has none", async () => {
    searchParams = 'tab=settings';
    render(<AmbassadorPage />);
    const first = await panel().findByRole('link', { name: 'First Program' });
    expect(first).toHaveAttribute(
      'href',
      '/admin/ambassador?tab=applications&application=application-1'
    );
    expect(first).toHaveAttribute('title', 'Open the application');
    fireEvent.click(first);
    expect(setSearchParams).toHaveBeenCalledWith({
      tab: 'applications',
      application: 'application-1',
    });
    // No application yet: the name opens the program's details on the Programs tab.
    const another = panel().getByRole('link', { name: 'Another Program' });
    expect(another).toHaveAttribute('title', 'Open the program’s details');
    fireEvent.click(another);
    expect(setSearchParams).toHaveBeenCalledWith({ tab: 'programs', program: 'program-another' });
    // A click with a modifier key is left to the browser, which opens the address in a new tab.
    setSearchParams.mockClear();
    fireEvent.click(first, { ctrlKey: true });
    expect(setSearchParams).not.toHaveBeenCalled();
  });

  it('says a program additional to another opens when that membership is held', async () => {
    searchParams = 'tab=settings';
    render(<AmbassadorPage />);
    const lead = (await panel().findByText('Leadership Role')).closest('tr');
    expect(
      within(lead).getByText(/additional to First Program \(opens when held\)/)
    ).toBeInTheDocument();
  });
});

describe('saved qualification dates', () => {
  it('sends the same application period from the dashboard and workspace', async () => {
    const application = {
      ...APPLICATIONS[0],
      qualificationPeriod: { start: '2026-01-01', end: '2026-03-31' },
    };
    const route = 'cms/ambassador/readiness/program-first?period=2026-01-01..2026-03-31';
    getJSON.mockImplementation(
      routes({
        'cms/ambassador/applications': { items: [application] },
        [route]: { readiness: READINESS },
      })
    );
    const view = render(<AmbassadorPage />);
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith(route));
    view.unmount();
    getJSON.mockClear();
    searchParams = 'tab=applications&application=application-1';
    render(<AmbassadorPage />);
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith(route));
  });
});

describe('A program held from the first day (joining), and its tiers', () => {
  const year = new Date().getFullYear();
  const member = {
    ...PROGRAMS[0],
    id: 'program-member',
    name: 'Example Member Program',
    joining: { model: 'member', since: null },
    membershipStatus: 'active',
    membership: { ...HELD, startDate: null, due: null, daysLeft: null },
    scoring: {
      unit: 'credits',
      tiers: [
        { label: 'First tier', credits: 10 },
        { label: 'Second tier', credits: 20 },
      ],
    },
    requirements: [],
  };
  const points = {
    id: 'evidence-points',
    docType: 'evidence',
    title: 'Example survey',
    date: `${year}-01-01`,
    sourceModule: 'manual',
    programIds: ['program-member'],
    metrics: { credits: 12 },
  };
  const open = async (program = member) => {
    getJSON.mockImplementation(
      routes({
        'cms/ambassador/programs': { items: [program] },
        'cms/ambassador/evidence': { items: [points] },
        'cms/ambassador/applications': { items: [] },
      })
    );
    searchParams = 'tab=programs';
    render(<AmbassadorPage />);
    const card = await waitFor(() =>
      screen.getByText('Example Member Program').closest('[data-testid="program-card"]')
    );
    await within(card).findByTestId('tier-progress');
    return within(card);
  };

  it('is a Member with its tier, takes entries, and offers no application', async () => {
    const card = await open();
    expect(card.getByText('Member')).toBeInTheDocument();
    expect(card.getByTestId('tier-progress')).toHaveTextContent(
      `${year}: First tier, 12 points · 8 points to Second tier`
    );
    expect(card.queryByRole('button', { name: /application/i })).toBeNull();
    postJSON.mockResolvedValue({
      success: true,
      id: 'evidence-new',
      item: { ...points, id: 'evidence-new' },
    });
    fireEvent.click(card.getByRole('button', { name: 'Add entry' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/^Title/), { target: { value: 'Interview' } });
    fireEvent.change(dialog.getByLabelText(/^Date/), { target: { value: '2026-05-01' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postJSON.mock.calls[0][1]).toMatchObject({
      title: 'Interview',
      sourceModule: 'manual',
      programIds: ['program-member'],
    });
  });

  it('imports its points sheet for this program only, and says what happened', async () => {
    const card = await open();
    fireEvent.click(card.getByRole('button', { name: 'Import points' }));
    const dialog = within(await screen.findByRole('dialog'));
    const text = 'Date,Activity,Points\n2026-05-01,Survey,1';
    fireEvent.change(dialog.getByLabelText('Choose the points spreadsheet'), {
      target: { files: [new File([text], 'points.csv', { type: 'text/csv' })] },
    });
    await waitFor(() => expect(dialog.getByLabelText('What will be imported')).toHaveValue(text));
    postJSON.mockResolvedValue({
      success: true,
      created: ['a'],
      existing: ['b', 'c'],
      updated: ['b'],
      skipped: 2,
      notInFile: 1,
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Import points' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/ambassador/evidence/import', {
        reader: 'program-points',
        text,
        programIds: ['program-member'],
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.mock.calls.at(-1)[0].description).toMatch(
      /^1 added · 1 with new points · 1 already in · 2 skipped .* · 1 from an earlier sheet/
    );
  });

  it('shows the tiers with an older server, and offers no points import it could not do', async () => {
    const { joining, ...old } = member;
    expect(joining).toBeDefined();
    const card = await open(old);
    expect(card.queryByRole('button', { name: 'Import points' })).toBeNull();
    expect(card.queryByRole('button', { name: 'Add entry' })).toBeNull();
  });
});
