/**
 * The fourth and last colour pass (#1951): AI Engine, Recording Hub, Labs,
 * Interviews, Newsletter Hub, Listen & Learn and Ambassador. Each decision
 * taken in those seven folders is held here by drawing the real component and
 * looking at what it draws.
 *
 * The rules being held are the ones in docs/standards/admin-design-system.md:
 * colour means a state and only a state; a setting someone chose is a kind,
 * drawn grey; a state always carries its word; nothing with a state colour is
 * faded; and a chosen thing has an edge or a fill, not only a shade.
 *
 * Every program named here is made up.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toneClasses, toneOf } from '@/lib/status';
import CatalogDrawer from '@/components/admin/ai-engine/CatalogDrawer';
import { DeveloperSecretReveal } from '@/components/admin/ai-engine/DeveloperApiTab';
import { McpOAuthResultBanner } from '@/components/admin/ai-engine/McpOAuth';
import { McpServerCard } from '@/components/admin/ai-engine/McpTab';
import PlaygroundTab from '@/components/admin/ai-engine/PlaygroundTab';
import {
  ProviderCard,
  ProviderIcon,
  StatusBadge as KeyStatusBadge,
} from '@/components/admin/ai-engine/ServicesTab';
import { TaskRowHeader } from '@/components/admin/ai-engine/TasksTab';
import { PROGRAM_STATE } from '@/components/admin/ambassador/ambassadorModel';
import { UpkeepLine } from '@/components/admin/ambassador/ProgramParts';
import { ProgramCard } from '@/components/admin/ambassador/ProgramsTab';
import { ProgramSettingsRow } from '@/components/admin/ambassador/SettingsTab';
import StagePanel from '@/components/admin/interviews/StagePanel';
import { LabRow } from '@/components/admin/labs/CatalogueTab';
import { STATUS_STYLES, labStatusInfo } from '@/components/admin/labs/labsView';
import { AgentCard, StatusBadge as JobStatusBadge } from '@/components/admin/labs/shared';
import ChapterRow from '@/components/admin/listen-and-learn/ChapterRow';
import RegenerationNotice from '@/components/admin/listen-and-learn/RegenerationNotice';
import { ProviderRow } from '@/components/admin/listen-and-learn/SettingsTab';
import AudienceRow from '@/components/admin/newsletter/AudienceRow';
import EmailFrame from '@/components/admin/newsletter/EmailFrame';
import { IssueCard } from '@/components/admin/newsletter/IssueList';
import { TrackingControls } from '@/components/admin/newsletter/settings/DomainDetail';
import {
  StatusBadge as ResendStatusBadge,
  statusVariant,
} from '@/components/admin/newsletter/settings/resendShared';
import { LiveLine, Sparkline } from '@/components/admin/recording-hub/DistributionTab';
import RecordingSettingsTab, { wasConnected } from '@/components/admin/recording-hub/SettingsTab';
import {
  ScriptThisButton,
  StatusBadge as TranscriptStatusBadge,
} from '@/components/admin/recording-hub/shared';
import { RankedList } from '@/components/admin/recording-hub/StatsTab';
import { TranscriptDetail, TranscriptRow } from '@/components/admin/recording-hub/TranscriptsTab';
import { ManualPaste } from '@/components/admin/recording-hub/uploadForms';
import IntegrationBadge, { BRANDS, markInk } from '@/components/admin/shared/IntegrationBadge';
import { Row as InterviewRow } from '@/pages/admin/InterviewsPage';
import {
  CHART_GREY,
  CHART_INK,
  CHART_TICK,
  CHART_TOOLTIP,
  CHART_TOOLTIP_ITEM,
} from '@/components/admin/shared/chartTheme';

// The folder this file is in (`src`). The test runner supplies `__dirname`
// by itself, but an ES module has none of its own, so it is worked out here
// and the file reads the same way under any runner.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/aiEngine', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    aiEngine: {
      ...actual.aiEngine,
      getEffectiveRouting: vi.fn().mockRejectedValue(new Error('not read in this test')),
    },
  };
});

/** A class that carries one of the three state colours. */
const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

/** A class that fades what it is on: `opacity-80`, or a text colour cut down (`text-bad/70`). */
const FADING = /(?<![\w:-])opacity-\d|text-[a-z-]+\/\d/;

/** A class that names a Tailwind palette colour, such as `bg-blue-100` or `dark:text-rose-300`. */
const PALETTE =
  /-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/;

/** A picture character (an emoji), which brings its own colours with it. */
const PICTURE_CHARACTER = /\p{Extended_Pictographic}/u;

/** A class that draws what it is on at part strength, such as `opacity-60`. */
const OPACITY = /(?<![\w:-])opacity-\d/;

/** Every class written on `element` or inside it, as one string. */
const classesIn = (element) =>
  [element, ...element.querySelectorAll('*')]
    .map((node) => node.getAttribute('class') ?? '')
    .join(' ');

/** The classes of one tone's filled chip (soft fill, edge and text), as a list. */
const box = (tone) => toneClasses(tone).box.split(' ');

const inRouter = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

const PROVIDER = {
  id: 'example-provider',
  name: 'Example Provider',
  description: 'A made-up provider.',
  status: 'untested',
  enabled: true,
};

describe('AI Engine: a key is ok or bad only once a test has run', () => {
  it('draws Connected as ok, Error as bad and Untested grey, each with its word', () => {
    const { rerender } = render(<KeyStatusBadge status="connected" />);
    expect(screen.getByText('Connected')).toHaveClass(
      toneClasses('ok').text,
      toneClasses('ok').bg,
      toneClasses('ok').border
    );
    rerender(<KeyStatusBadge status="error" />);
    expect(screen.getByText('Error')).toHaveClass(
      toneClasses('bad').text,
      toneClasses('bad').bg,
      toneClasses('bad').border
    );
    rerender(<KeyStatusBadge status="untested" />);
    const untested = screen.getByText('Untested');
    expect(untested.className).not.toMatch(STATUS_CLASS);
    expect(untested).toHaveClass('text-muted-foreground', 'border-border');
    // A status this list has never heard of is also "not known", never ok.
    rerender(<KeyStatusBadge status="something-new" />);
    expect(screen.getByText('Untested').className).not.toMatch(STATUS_CLASS);
  });

  it('draws one grey icon for every provider, with no picture character', () => {
    const { container } = render(<ProviderIcon />);
    const icon = container.querySelector('svg');
    expect(icon).toHaveClass('text-muted-foreground');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(container.textContent).not.toMatch(PICTURE_CHARACTER);
  });

  it('marks a provider that is switched off with a dashed edge, not a ring or a fade', () => {
    const noop = () => {};
    const { container, unmount } = inRouter(
      <ProviderCard
        provider={{ ...PROVIDER, enabled: false, status: 'error', lastError: 'A made-up error.' }}
        onToggle={noop}
        onTest={noop}
        onHideModel={noop}
      />
    );
    const offCard = container.firstElementChild;
    expect(offCard).toHaveClass('border-dashed');
    // The card is off and its key failed its test: the failure keeps its full
    // colour, because nothing with a state colour is faded.
    expect(classesIn(container)).not.toMatch(FADING);
    expect(classesIn(container)).not.toMatch(PALETTE);
    expect(screen.getByText('Error')).toHaveClass(toneClasses('bad').text);
    expect(screen.getByRole('switch', { name: 'Enable Example Provider' })).not.toBeChecked();
    expect(container.textContent).not.toMatch(PICTURE_CHARACTER);
    unmount();

    const on = inRouter(
      <ProviderCard provider={PROVIDER} onToggle={noop} onTest={noop} onHideModel={noop} />
    );
    const onCard = on.container.firstElementChild;
    expect(onCard).not.toHaveClass('border-dashed');
    // Being switched on is a setting, so it is not drawn as a state or as a
    // coloured ring: the switch says it.
    expect(onCard.className).not.toMatch(/ring-/);
    expect(onCard.className).not.toMatch(STATUS_CLASS);
    expect(screen.getByRole('switch', { name: 'Enable Example Provider' })).toBeChecked();
  });

  it('marks a tool server that is switched off the same way', () => {
    const noop = () => {};
    const server = {
      id: 'example-server',
      name: 'Example Server',
      description: 'A made-up tool server.',
      url: 'https://example.com/mcp',
      status: 'connected',
      enabled: false,
      tools: [],
    };
    const { container, unmount } = inRouter(
      <McpServerCard server={server} onToggle={noop} onSync={noop} onRemove={noop} />
    );
    expect(container.firstElementChild).toHaveClass('border-dashed');
    expect(classesIn(container)).not.toMatch(FADING);
    expect(classesIn(container)).not.toMatch(PALETTE);
    unmount();

    const on = inRouter(
      <McpServerCard
        server={{ ...server, enabled: true }}
        onToggle={noop}
        onSync={noop}
        onRemove={noop}
      />
    );
    expect(on.container.firstElementChild).not.toHaveClass('border-dashed');
    expect(on.container.firstElementChild.className).not.toMatch(/ring-/);
  });

  it('shows which Playground mode is chosen by a filled button that says it is pressed', () => {
    inRouter(<PlaygroundTab providers={[]} servers={[]} />);
    const ai = screen.getByRole('button', { name: 'AI Provider' });
    const mcp = screen.getByRole('button', { name: 'MCP Tool' });
    expect(ai).toHaveAttribute('aria-pressed', 'true');
    expect(ai).toHaveClass('bg-primary', 'text-primary-foreground');
    expect(mcp).toHaveAttribute('aria-pressed', 'false');
    expect(mcp).toHaveClass('border', 'border-border');
    expect(mcp).not.toHaveClass('bg-primary');

    fireEvent.click(mcp);
    expect(mcp).toHaveAttribute('aria-pressed', 'true');
    expect(mcp).toHaveClass('bg-primary', 'text-primary-foreground');
    expect(ai).toHaveAttribute('aria-pressed', 'false');
    // The two labels are words only.
    expect(ai.textContent + mcp.textContent).not.toMatch(PICTURE_CHARACTER);
    expect(ai.className + mcp.className).not.toMatch(PALETTE);
  });

  it('draws a task that is public as a kind (grey) and a routing problem as a warning', () => {
    render(
      <TaskRowHeader
        task="exampleTask"
        resolved={{ label: 'Example task', modality: 'text', public: true, description: 'd' }}
        badges={['no eligible model']}
        rejection={null}
        providers={[]}
      />
    );
    const isPublic = screen.getByText('public');
    expect(isPublic.className).not.toMatch(STATUS_CLASS);
    expect(isPublic.className).not.toMatch(PALETTE);
    expect(screen.getByText('no eligible model')).toHaveClass(...box('warn'));
  });

  it('shows a new key as plain text on the card surface inside its warning box', () => {
    render(
      <DeveloperSecretReveal
        secret="made-up-key-value"
        organizerName="Example Organizer"
        onDismiss={() => {}}
      />
    );
    const region = screen.getByRole('region', { name: "The organizer's new key" });
    expect(region).toHaveClass(toneClasses('warn').bg, toneClasses('warn').border);
    const key = screen.getByTestId('developer-secret');
    expect(key).toHaveClass('bg-card', 'text-foreground');
    expect(key.className).not.toMatch(STATUS_CLASS);
    expect(classesIn(region)).not.toMatch(PALETTE);
  });
});

describe('Recording Hub: a state has its word and its tone; a measurement is grey', () => {
  it('draws published as ok, failed as bad and a draft as a plain outline', () => {
    const { rerender } = render(<TranscriptStatusBadge status="published" />);
    expect(screen.getByText('published')).toHaveClass(...box('ok'));
    rerender(<TranscriptStatusBadge status="failed" />);
    expect(screen.getByText('failed')).toHaveClass(...box('bad'));
    rerender(<TranscriptStatusBadge status="draft" />);
    expect(screen.getByText('draft').className).not.toMatch(STATUS_CLASS);
    rerender(<TranscriptStatusBadge status={undefined} />);
    expect(screen.getByText('draft').className).not.toMatch(STATUS_CLASS);
  });

  it('draws an episode that is live on the host as ok, and any other host status plain', () => {
    const { rerender } = render(<LiveLine row={{ hostStatus: 'publish' }} days={30} />);
    expect(screen.getByText('Live')).toHaveClass(...box('ok'));
    rerender(<LiveLine row={{ hostStatus: 'draft' }} days={30} />);
    expect(screen.getByText('Draft on Podbean').className).not.toMatch(STATUS_CLASS);
    rerender(<LiveLine row={{ hostStatus: '' }} days={30} />);
    expect(screen.getByText('Unknown').className).not.toMatch(STATUS_CLASS);
  });

  it('draws the downloads bars and the share bars in grey and ink', () => {
    const { container, unmount } = render(
      <Sparkline byDay={{ '2099-01-01': 3, '2099-01-02': 0, '2099-01-03': 9 }} />
    );
    const bars = container.querySelectorAll('span[title]');
    expect(bars).toHaveLength(3);
    for (const bar of bars) expect(bar).toHaveClass('bg-muted-foreground');
    expect(classesIn(container)).not.toMatch(STATUS_CLASS);
    expect(classesIn(container)).not.toMatch(PALETTE);
    unmount();

    const ranked = render(<RankedList title="Top countries" map={{ Examplia: 6, Otherland: 2 }} />);
    const list = screen.getByRole('list', { name: 'Top countries' });
    const fills = list.querySelectorAll('[aria-hidden="true"] > div');
    expect(fills).toHaveLength(2);
    for (const fill of fills) expect(fill).toHaveClass('bg-foreground');
    expect(classesIn(ranked.container)).not.toMatch(STATUS_CLASS);
    expect(classesIn(ranked.container)).not.toMatch(PALETTE);
  });

  it('draws the note over the paste form plain, because it is always there', () => {
    render(<ManualPaste onSaved={() => {}} />);
    const note = screen.getByText(/A manual fallback/);
    expect(note.className).not.toMatch(STATUS_CLASS);
    expect(note).toHaveClass('bg-muted', 'text-foreground');
    expect(note.querySelector('svg')).toBeInTheDocument();
  });

  it('says a failed read of one section in words, as a warning', () => {
    render(<RankedList title="Sources" map={{}} error={{ message: 'A made-up failure.' }} />);
    const note = screen.getByText(/Could not read this from Podbean/);
    expect(note).toHaveClass(toneClasses('warn').text);
    expect(note.className).not.toMatch(FADING);
  });

  it('draws "Script this" as a plain button, and says it is working with a spinner', () => {
    const { rerender } = render(
      <ScriptThisButton
        label="Example recording"
        payload={{}}
        busyKey="k"
        onScriptThis={() => {}}
      />
    );
    const button = screen.getByRole('button', { name: 'Script this: Example recording' });
    expect(button.className).not.toMatch(STATUS_CLASS);
    expect(button.className).not.toMatch(PALETTE);
    rerender(
      <ScriptThisButton
        label="Example recording"
        payload={{}}
        busyKey="k"
        busy
        onScriptThis={() => {}}
      />
    );
    expect(button).toBeDisabled();
    expect(button.querySelector('svg')).toHaveClass('animate-spin');
  });

  it('draws the connection as a state and the standing advice as a plain box', () => {
    const hub = (connection) => ({
      connection,
      hasRefreshToken: false,
      refreshState: {},
      markConnected: () => {},
    });
    const { unmount } = inRouter(<RecordingSettingsTab hub={hub('connected')} />);
    const connected = screen.getByText('Connected').closest('div');
    expect(connected).toHaveClass(...box('ok'));
    const connectedIcon = connected.querySelector('svg').getAttribute('class');
    // Advice that is on the page whatever the connection is doing is not a
    // state, so it takes no state colour.
    const advice = screen.getByText('If the Library stops working').closest('div');
    expect(advice.className).not.toMatch(STATUS_CLASS);
    expect(advice).toHaveClass('bg-muted', 'text-foreground');
    for (const block of document.querySelectorAll('pre, code')) {
      expect(block.className).not.toMatch(PALETTE);
    }
    unmount();

    // Never set up: "off", which is grey.
    const never = inRouter(<RecordingSettingsTab hub={hub('disconnected')} />);
    const off = screen.getByTestId('plaud-connection');
    expect(off.textContent.trim()).toMatch(/^Not connected/);
    expect(off.className).not.toMatch(STATUS_CLASS);
    const offIcon = off.querySelector('svg').getAttribute('class');
    // The states do not share an icon.
    expect(offIcon).not.toBe(connectedIcon);
    never.unmount();

    // Was connected and is not now: a warning, with a third icon.
    inRouter(
      <RecordingSettingsTab
        hub={{ ...hub('disconnected'), hasRefreshToken: true, refreshState: {} }}
      />
    );
    const lapsed = screen.getByTestId('plaud-connection');
    expect(lapsed.textContent.trim()).toMatch(/^Not connected/);
    expect(lapsed).toHaveClass(...box('warn'));
    const lapsedIcon = lapsed.querySelector('svg').getAttribute('class');
    expect(lapsedIcon).not.toBe(offIcon);
    expect(lapsedIcon).not.toBe(connectedIcon);
  });

  it('tells "never set up" from "was connected" by what the record holds', () => {
    expect(wasConnected({ hasRefreshToken: false, refreshState: {} })).toBe(false);
    expect(wasConnected({ hasRefreshToken: false, refreshState: null })).toBe(false);
    expect(wasConnected({ hasRefreshToken: true, refreshState: {} })).toBe(true);
    expect(
      wasConnected({ hasRefreshToken: false, refreshState: { expiresAt: '2099-01-01' } })
    ).toBe(true);
    expect(
      wasConnected({ hasRefreshToken: false, refreshState: { lastTokenRefresh: '2099-01-01' } })
    ).toBe(true);
  });

  it('draws a failed renewal as a warning while connected, and as a failure once it has stopped', () => {
    const hub = (connection) => ({
      connection,
      hasRefreshToken: true,
      refreshState: { error: 'A made-up refusal.', expiresAt: '2099-01-01T00:00:00Z' },
      markConnected: () => {},
    });
    const { unmount } = inRouter(<RecordingSettingsTab hub={hub('connected')} />);
    const working = screen.getByTestId('plaud-refresh-failed');
    expect(working.textContent).toMatch(/Last refresh failed: A made-up refusal\./);
    expect(working).toHaveClass(toneClasses('warn').text);
    const warningIcon = working.querySelector('svg').getAttribute('class');
    expect(warningIcon).toBeTruthy();
    unmount();

    inRouter(<RecordingSettingsTab hub={hub('disconnected')} />);
    const stopped = screen.getByTestId('plaud-refresh-failed');
    expect(stopped).toHaveClass(toneClasses('bad').text);
    expect(stopped.querySelector('svg').getAttribute('class')).not.toBe(warningIcon);
  });

  it('draws "truncated" and "audio failed" the same way on the list and on the review page', () => {
    const item = {
      id: 't-1',
      title: 'Example episode',
      status: 'draft',
      truncated: true,
      audioError: 'A made-up failure.',
      generatedAt: '2099-01-01T00:00:00Z',
    };
    const noop = () => {};
    const { unmount } = inRouter(
      <TranscriptRow item={item} onOpen={noop} onReview={noop} onRetry={noop} busy="" />
    );
    expect(screen.getByText('truncated')).toHaveClass(...box('warn'));
    expect(screen.getByText('audio failed')).toHaveClass(...box('bad'));
    unmount();

    inRouter(<TranscriptDetail item={item} onBack={noop} />);
    expect(screen.getByText('truncated')).toHaveClass(...box('warn'));
  });
});

describe('Labs: a job and an agent say their state in a word, with one tone each', () => {
  it('gives every job status its tone: waiting, running and cancelled grey', () => {
    const edgeAndText = (tone) => `${toneClasses(tone).border} ${toneClasses(tone).text}`;
    expect(STATUS_STYLES.succeeded).toBe(edgeAndText('ok'));
    // A job an agent is running needs nobody's attention: its chip is grey
    // and says "claimed", the same grey as one that is waiting.
    expect(STATUS_STYLES.claimed).not.toMatch(STATUS_CLASS);
    expect(STATUS_STYLES.claimed).toBe(STATUS_STYLES.queued);
    expect(STATUS_STYLES.failed).toBe(edgeAndText('bad'));
    // A job that ran out of time did not finish: it is a failure, not a
    // fourth colour.
    expect(STATUS_STYLES.timeout).toBe(edgeAndText('bad'));
    expect(STATUS_STYLES.queued).not.toMatch(STATUS_CLASS);
    expect(STATUS_STYLES.cancelled).not.toMatch(STATUS_CLASS);
    for (const [status, classes] of Object.entries(STATUS_STYLES)) {
      expect(classes, status).not.toMatch(PALETTE);
      expect(classes, status).not.toMatch(FADING);
    }
  });

  it('draws each job chip with its own word, and an unknown status grey', () => {
    const { rerender } = render(<JobStatusBadge status="timeout" />);
    for (const status of Object.keys(STATUS_STYLES)) {
      rerender(<JobStatusBadge status={status} />);
      const chip = screen.getByText(status);
      for (const name of STATUS_STYLES[status].split(' ')) expect(chip).toHaveClass(name);
    }
    rerender(<JobStatusBadge status="something-new" />);
    expect(screen.getByText('something-new').className).not.toMatch(STATUS_CLASS);
  });

  it('draws an agent as Online (ok) or the shared Offline chip, with the same grey server icon', () => {
    const now = Date.parse('2099-01-01T12:00:00Z');
    const agent = (lastSeenAt) => ({
      id: 'example-agent',
      agentId: 'example-agent',
      active: true,
      lastSeenAt,
      jobTypes: [],
    });
    const { container, unmount } = render(
      <AgentCard agent={agent(new Date(now - 5000).toISOString())} now={now} />
    );
    const onlineChip = screen.getByText('Online');
    expect(onlineChip).toHaveClass(...box('ok'));
    expect(onlineChip).toHaveAttribute('data-tone', 'ok');
    const onlineIcon = onlineChip.querySelector('svg').getAttribute('class');
    const icon = container.querySelector('svg');
    expect(icon).toHaveClass('text-muted-foreground');
    expect(classesIn(container)).not.toMatch(FADING);
    unmount();

    const offline = render(
      <AgentCard agent={agent(new Date(now - 86400000).toISOString())} now={now} />
    );
    // Offline is the ink chip with the unplugged icon that every other Page
    // draws for "did not answer". It is not the bad colour, which would read
    // as "answered and said no".
    const offlineChip = screen.getByText('Offline');
    expect(offlineChip.className).not.toMatch(STATUS_CLASS);
    expect(offlineChip).toHaveClass('bg-foreground', 'text-background');
    expect(offlineChip).toHaveAttribute('data-status', 'offline');
    expect(offlineChip.querySelector('svg').getAttribute('class')).not.toBe(onlineIcon);
    // The picture of a server does not change colour with the state: the
    // chip beside the name says it.
    expect(offline.container.querySelector('svg')).toHaveClass('text-muted-foreground');
    expect(offline.container.querySelector('svg').getAttribute('class')).not.toMatch(STATUS_CLASS);
    expect(classesIn(offline.container)).not.toMatch(PALETTE);
  });
});

describe('Interviews: a stopped interview says why in the bad tone', () => {
  it('draws the failure as a bad box under the stage in words', () => {
    const { container } = render(
      <StagePanel
        doc={{ interview: { stage: 'failed', error: 'A made-up failure.' } }}
        busy=""
        onTranscribe={() => {}}
        onDraft={() => {}}
      />
    );
    expect(screen.getByText('A made-up failure.')).toHaveClass(...box('bad'));
    expect(screen.getByTestId('interview-stage').textContent).not.toBe('');
    expect(classesIn(container)).not.toMatch(PALETTE);
    expect(classesIn(container)).not.toMatch(FADING);
  });

  it('says a step is running with a spinner and words, in no state colour', () => {
    const { container } = render(
      <StagePanel
        doc={{ interview: { stage: 'transcribing' } }}
        busy=""
        onTranscribe={() => {}}
        onDraft={() => {}}
      />
    );
    const status = screen.getByRole('status');
    expect(status.querySelector('svg')).toHaveClass('animate-spin');
    expect(screen.getByTestId('interview-stage').textContent).not.toBe('');
    expect(classesIn(container)).not.toMatch(STATUS_CLASS);
  });
});

describe('Newsletter Hub: the open issue has an edge, and a Resend status has its tone', () => {
  it('rings the chosen issue and says it is pressed; the other has a plain edge', () => {
    const noop = () => {};
    render(
      <ul>
        <IssueCard
          row={{ id: 'issue-2099-01-05', status: 'draft' }}
          selected
          busy={false}
          onSelect={noop}
          onDelete={noop}
        />
        <IssueCard
          row={{ id: 'issue-2099-01-12', status: 'draft' }}
          selected={false}
          busy={false}
          onSelect={noop}
          onDelete={noop}
        />
      </ul>
    );
    const [chosen, other] = screen
      .getAllByRole('button')
      .filter((button) => button.hasAttribute('aria-pressed'));
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(chosen).toHaveClass('border-primary', 'ring-1', 'ring-primary');
    expect(other).toHaveAttribute('aria-pressed', 'false');
    expect(other).toHaveClass('border-border');
    expect(other.className).not.toMatch(/ring-/);
    // A draft is a kind of issue here: its chip is grey.
    for (const chip of screen.getAllByText('Draft')) {
      expect(chip.className).not.toMatch(STATUS_CLASS);
    }
    // The delete mark is the one "this removes something" colour.
    const [remove] = screen.getAllByRole('button', { name: /^Delete / });
    expect(remove).toHaveClass('bg-destructive', 'text-destructive-foreground');
    expect(remove.className).not.toMatch(PALETTE);
  });

  it('draws a good Resend status as ok, a failed one as bad and any other grey', () => {
    expect(statusVariant('verified')).toBe('ok');
    expect(statusVariant('delivered')).toBe('ok');
    expect(statusVariant('bounced')).toBe('bad');
    expect(statusVariant('temporary_failure')).toBe('bad');
    // A send someone cancelled is a choice, not a failure.
    expect(statusVariant('canceled')).toBe('secondary');
    expect(statusVariant('pending')).toBe('secondary');
    expect(statusVariant('')).toBe('secondary');

    const { rerender } = render(<ResendStatusBadge status="verified" />);
    expect(screen.getByText('verified')).toHaveClass(...box('ok'));
    rerender(<ResendStatusBadge status="temporary_failure" />);
    expect(screen.getByText('temporary failure')).toHaveClass(...box('bad'));
    rerender(<ResendStatusBadge status="pending" />);
    expect(screen.getByText('pending').className).not.toMatch(STATUS_CLASS);
  });
});

describe('Listen & Learn: a row being moved is dashed, and a failed new take is a warning', () => {
  const chapter = (over = {}) => ({
    id: 'azure_ex-100_area-1',
    setId: 'azure_ex-100',
    areaSlug: 'area-1',
    areaName: 'Example chapter',
    title: 'Example chapter',
    kind: 'guide',
    status: 'published',
    order: 0,
    versionCount: 1,
    versions: [],
    droppedFromGuide: false,
    transcript: [],
    ...over,
  });
  const actions = {
    review: () => {},
    regenerate: () => {},
    rename: () => {},
    move: () => {},
    archive: () => {},
    remove: () => {},
    versions: () => {},
    keepCurrent: () => {},
  };
  const drag = (dragging) => ({
    dragging,
    onDragStart: () => {},
    onDragOver: () => {},
    onDrop: () => {},
  });

  it('marks the row being dragged with a dashed ink edge, never by fading it', () => {
    const { container, unmount } = inRouter(
      <ol>
        <ChapterRow
          chapter={chapter()}
          book={{ kind: 'course' }}
          index={0}
          count={2}
          busy={false}
          actions={actions}
          drag={drag(true)}
        />
      </ol>
    );
    const row = container.querySelector('li');
    expect(row).toHaveClass('border-dashed', 'border-foreground');
    expect(row.className).not.toMatch(FADING);
    // The row is published: its chip keeps its full colour while it moves.
    expect(within(row).getByText('Published').className).not.toMatch(FADING);
    unmount();

    const still = inRouter(
      <ol>
        <ChapterRow
          chapter={chapter()}
          book={{ kind: 'course' }}
          index={0}
          count={2}
          busy={false}
          actions={actions}
          drag={drag(false)}
        />
      </ol>
    );
    expect(still.container.querySelector('li')).not.toHaveClass('border-dashed');
    expect(classesIn(still.container)).not.toMatch(PALETTE);
  });

  it('says a failed new take in a warning box with an icon and the sentence', () => {
    render(
      <RegenerationNotice
        chapter={chapter({ lastError: { message: 'A made-up failure.', at: '2099-01-01' } })}
        busy={false}
        onRetry={() => {}}
        onKeepCurrent={() => {}}
      />
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass(...box('warn'));
    expect(alert.querySelector('svg')).toBeInTheDocument();
    expect(alert.textContent).toMatch(/The last regeneration failed/);
    expect(alert.textContent).toMatch(/The published take is still playing/);
    expect(classesIn(alert)).not.toMatch(FADING);
  });
});

describe('Ambassador: a program that is switched off is dashed, and its state stays readable', () => {
  const program = (over = {}) => ({
    id: 'program-example',
    name: 'Example Program',
    provider: 'Example Provider',
    category: 'community',
    description: 'A made-up program.',
    membershipStatus: 'active',
    requirements: [],
    ...over,
  });
  const card = (subject) => (
    <ProgramCard
      program={subject}
      programs={[subject]}
      byId={new Map([[subject.id, subject]])}
      today="2099-01-01"
      evidenceRows={[]}
      pursued={false}
      starting={false}
      onDetails={() => {}}
      onStart={() => {}}
    />
  );

  it('draws a program card with its state readable, never dashed, faded or in a raw colour', () => {
    // A disabled program is not a card at all (it is kept on Settings), so a
    // card has no switched-off look to draw.
    inRouter(card(program()));
    const on = screen.getByTestId('program-card');
    expect(on).not.toHaveClass('border-dashed');
    expect(within(on).queryByText('Disabled')).toBeNull();
    expect(within(on).getByText('Active')).toBeInTheDocument();
    expect(classesIn(on)).not.toMatch(OPACITY);
    expect(classesIn(on)).not.toMatch(PALETTE);
  });

  it('draws Enabled and Disabled on Settings as two grey chips with different icons', () => {
    const noop = () => {};
    const row = (subject) => (
      <table>
        <tbody>
          <ProgramSettingsRow
            program={subject}
            index={0}
            count={1}
            busy={false}
            gate={{ gated: false, unlocked: true }}
            application={null}
            onMove={noop}
            onEdit={noop}
            onDelete={noop}
            onPatch={noop}
            onApplicationState={noop}
          />
        </tbody>
      </table>
    );
    // Whether a program is offered is a switch the owner sets: a setting, so
    // "Enabled" is not drawn in the ok colour.
    const { unmount } = render(row(program()));
    const enabled = screen.getByText('Enabled');
    expect(PROGRAM_STATE.enabled.tone).toBe('muted');
    expect(enabled).toHaveAttribute('data-tone', toneOf(PROGRAM_STATE.enabled.tone));
    expect(['ok', 'warn', 'bad']).not.toContain(enabled.getAttribute('data-tone'));
    expect(enabled.className).not.toMatch(STATUS_CLASS);
    expect(enabled.className).not.toMatch(FADING);
    const enabledIcon = enabled.querySelector('svg').getAttribute('class');
    unmount();

    render(row(program({ enabled: false })));
    const disabled = screen.getByText('Disabled');
    expect(disabled.className).not.toMatch(STATUS_CLASS);
    expect(disabled.querySelector('svg').getAttribute('class')).not.toBe(enabledIcon);
    // The row itself is not faded either: its membership can still be a state.
    expect(disabled.closest('tr').className).not.toMatch(OPACITY);
    expect(screen.getByRole('button', { name: 'Re-enable' })).toBeInTheDocument();
  });

  it("keeps a Settings row's buttons on one line, the middle one as wide for either word", () => {
    const noop = () => {};
    const row = (subject) => (
      <table>
        <tbody>
          <ProgramSettingsRow
            program={subject}
            index={0}
            count={1}
            busy={false}
            gate={{ gated: false, unlocked: true }}
            application={null}
            onMove={noop}
            onEdit={noop}
            onDelete={noop}
            onPatch={noop}
            onApplicationState={noop}
          />
        </tbody>
      </table>
    );
    const width = (button) => button.className.split(' ').filter((c) => /^w-/.test(c));
    const { unmount } = render(row(program()));
    const disable = screen.getByRole('button', { name: 'Disable' });
    expect(disable).toHaveClass('whitespace-nowrap', 'shrink-0');
    expect(width(disable)).toHaveLength(1);
    const disableWidth = width(disable);
    // The row's tile is drawn even for an organisation with no logo.
    expect(screen.getByTestId('organisation-logo')).toHaveTextContent('E');
    unmount();

    render(row(program({ enabled: false })));
    const enable = screen.getByRole('button', { name: 'Re-enable' });
    expect(enable).toHaveClass('whitespace-nowrap', 'shrink-0');
    expect(width(enable)).toEqual(disableWidth);
    expect(enable.parentElement).toHaveClass('flex-nowrap');
  });

  it('draws an activity requirement that is not yet met as a warning, in words', () => {
    const progress = (met) => ({
      minCount: 2,
      current: { label: 'This period', count: met ? 2 : 1, end: '2099-03-31', met },
    });
    const { rerender } = render(<UpkeepLine progress={progress(false)} />);
    const open = screen.getByTestId('program-upkeep');
    expect(open).toHaveClass(toneClasses('warn').text);
    expect(open.className).not.toMatch(FADING);
    expect(open.textContent).toMatch(/This period: .* filed here/);
    rerender(<UpkeepLine progress={progress(true)} />);
    expect(screen.getByTestId('program-upkeep').className).not.toMatch(STATUS_CLASS);
  });
});

describe('Charts and form controls take the theme, not a colour of their own', () => {
  it('builds every chart colour from a theme token', () => {
    const values = [
      CHART_INK,
      CHART_GREY,
      CHART_TICK.fill,
      CHART_TOOLTIP.backgroundColor,
      CHART_TOOLTIP.borderColor,
      CHART_TOOLTIP.color,
      CHART_TOOLTIP_ITEM.color,
    ];
    for (const value of values) expect(value).toMatch(/^hsl\(var\(--[a-z-]+\)\)$/);
    // The box under the pointer is written in the box's own text colour, not
    // in the colour of the series it describes.
    expect(CHART_TOOLTIP_ITEM.color).toBe(CHART_TOOLTIP.color);
    expect(CHART_TOOLTIP.backgroundColor).toBe('hsl(var(--popover))');
    expect(CHART_TOOLTIP.color).toBe('hsl(var(--popover-foreground))');
  });

  it('gives every chart that uses the shared hover box the shared text colour for its rows too', () => {
    // Without `itemStyle` the chart library writes each row of the hover box
    // in its series' colour: grey on the box in the dark theme.
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.jsx$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(full);
      }
    };
    walk(path.resolve(__dirname, 'components/admin'));
    walk(path.resolve(__dirname, 'pages/admin'));
    const users = files.filter((file) =>
      fs.readFileSync(file, 'utf8').includes('contentStyle={CHART_TOOLTIP}')
    );
    expect(users.length).toBeGreaterThanOrEqual(4);
    for (const file of users) {
      const source = fs.readFileSync(file, 'utf8');
      const boxes = source.split('contentStyle={CHART_TOOLTIP}').length - 1;
      const rows = source.split('itemStyle={CHART_TOOLTIP_ITEM}').length - 1;
      expect(rows, path.basename(file)).toBe(boxes);
    }
  });

  it('colours tick boxes, radio buttons and sliders with the main button colour, in the portal only', () => {
    const css = fs.readFileSync(path.resolve(__dirname, 'index.css'), 'utf8');
    // The property itself, not a custom property that ends in the same words
    // (the public themes have one of those).
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*(?<![\w-])accent-color[^{}]*)\}/g)];
    expect(rules).toHaveLength(1);
    const [[, selector, body]] = rules;
    // Under `[data-admin]`, which the admin shell sets on <html>: the public
    // site keeps the browser's own colour.
    expect(selector.replace(/\/\*[\s\S]*?\*\//g, '').trim()).toBe(':root[data-admin]');
    expect(body).toMatch(/accent-color:\s*hsl\(var\(--primary\)\)/);
  });
});

describe('What the review of the last pass changed', () => {
  it('draws the note under the tracking switches plain, because it is always there', () => {
    render(
      <TrackingControls
        domain={{ id: 'd-1', open_tracking: false, click_tracking: false }}
        busy={new Set()}
        onToggle={() => {}}
      />
    );
    const note = screen.getByText(/Open tracking needs the tracking subdomain CNAME/).closest('p');
    expect(note.className).not.toMatch(STATUS_CLASS);
    expect(note).toHaveClass('text-muted-foreground');
    expect(note.querySelector('svg')).toBeInTheDocument();
  });

  it('draws a failed renewal of a model list as a warning with an icon: the models are still offered', () => {
    const noop = () => {};
    inRouter(
      <ProviderCard
        provider={{ ...PROVIDER, status: 'connected' }}
        catalogEntry={{
          models: { 'example-model': { id: 'example-model', status: 'live' } },
          refresh: { lastOk: '2099-01-01T00:00:00Z', lastError: 'A made-up timeout.' },
        }}
        onToggle={noop}
        onTest={noop}
        onHideModel={noop}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Models for Example Provider' }));
    const line = screen.getByText('Last refresh failed: A made-up timeout.').closest('p');
    expect(line).toHaveClass(toneClasses('warn').text);
    expect(line.className).not.toMatch(/-bad/);
    expect(line.querySelector('svg')).toBeInTheDocument();
  });

  it('draws the same failure in the model catalogue as a warning with an icon', async () => {
    const entry = (refresh) => ({
      models: { 'example-model': { id: 'example-model', status: 'live' } },
      stale: false,
      refresh,
    });
    render(
      <CatalogDrawer
        open
        onOpenChange={() => {}}
        catalog={{
          providers: {
            'example-provider': entry({
              lastOk: '2099-01-01T00:00:00Z',
              lastError: 'A made-up timeout.',
            }),
            'second-provider': entry({ lastOk: '2099-01-01T00:00:00Z' }),
          },
        }}
        providers={[
          { id: 'example-provider', name: 'Example Provider' },
          { id: 'second-provider', name: 'Second Provider' },
        ]}
        onHideModel={() => {}}
        onRefresh={() => {}}
      />
    );
    const failed = await screen.findByText(/last refresh failed: A made-up timeout\./);
    const line = failed.closest('span.inline-flex');
    expect(line).toHaveClass(toneClasses('warn').text);
    expect(line.querySelector('svg')).toBeInTheDocument();
    // A list that renewed without trouble says so in grey, with no icon.
    const fine = within(screen.getByRole('region', { name: 'Models for Second Provider' }))
      .getByText(/^List /)
      .closest('span.inline-flex');
    expect(fine.className).not.toMatch(STATUS_CLASS);
    expect(fine.querySelector('svg')).toBeNull();
  });

  it('draws the X that dismisses a sign-in result in grey, not faded', () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/admin/ai-engine',
            state: { mcpOAuth: { tone: 'error', message: 'A made-up refusal.' } },
          },
        ]}
      >
        <McpOAuthResultBanner />
      </MemoryRouter>
    );
    const dismiss = screen.getByRole('button', { name: 'Dismiss' });
    expect(dismiss.className).not.toMatch(OPACITY);
    expect(dismiss).toHaveClass('text-muted-foreground');
  });

  it('draws a lab that is listed and one that is held back as two grey chips with different icons', () => {
    // A lab's status is a field set by hand in the catalogue file: a setting.
    const lab = (over) => ({
      id: 'example-lab',
      title: 'Example lab',
      providers: [],
      difficulty: 'intermediate',
      estimatedMinutes: 15,
      steps: [],
      status: 'available',
      ...over,
    });
    expect(labStatusInfo(lab()).tone).toBe('muted');
    expect(labStatusInfo(lab({ status: 'coming' })).tone).toBe('muted');
    const row = (subject) => (
      <table>
        <tbody>
          <LabRow lab={subject} jobTypes={[]} onWatchJob={() => {}} />
        </tbody>
      </table>
    );
    const { unmount } = inRouter(row(lab()));
    const available = screen.getByText('Available');
    expect(available.className).not.toMatch(STATUS_CLASS);
    expect(['ok', 'warn', 'bad']).not.toContain(available.getAttribute('data-tone'));
    const availableIcon = available.querySelector('svg').getAttribute('class');
    unmount();

    inRouter(
      row(lab({ status: 'coming', comingSince: '2099-01-01', comingReason: 'a made-up reason' }))
    );
    const held = screen.getByText('Not yet listed');
    expect(held.className).not.toMatch(STATUS_CLASS);
    expect(held).toHaveAttribute('title', expect.stringContaining('a made-up reason'));
    expect(held.querySelector('svg').getAttribute('class')).not.toBe(availableIcon);
  });

  it('draws a stopped interview on the list in the bad tone with an icon, and any other stage plain', () => {
    const { unmount } = inRouter(
      <ul>
        <InterviewRow
          item={{
            id: 'i-1',
            title: 'Example interview',
            stage: 'failed',
            stageError: 'A made-up failure.',
          }}
        />
      </ul>
    );
    const stopped = screen.getByText(/A made-up failure\./).closest('p');
    expect(stopped).toHaveClass(toneClasses('bad').text);
    expect(stopped.querySelector('svg')).toBeInTheDocument();
    unmount();

    inRouter(
      <ul>
        <InterviewRow item={{ id: 'i-2', title: 'Example interview', stage: 'drafted' }} />
      </ul>
    );
    const row = screen.getByRole('listitem');
    expect(classesIn(row)).not.toMatch(STATUS_CLASS);
    expect(row.querySelector('p svg')).toBeNull();
  });

  it('keeps the filled ink chip for Offline: Subscribed and "runs today" are outlines', () => {
    const INK_FILL = /(?<![\w-])bg-(?:primary|foreground)(?![\w/-])/;
    const contact = (unsubscribed) => ({
      id: 'c-1',
      email: 'reader@example.com',
      unsubscribed,
      created_at: '2099-01-01T00:00:00Z',
    });
    const row = (subject) => (
      <table>
        <tbody>
          <AudienceRow contact={subject} busy={false} onToggle={() => {}} onRemove={() => {}} />
        </tbody>
      </table>
    );
    const { unmount } = render(row(contact(false)));
    const subscribed = screen.getByText('Subscribed');
    expect(subscribed.className).not.toMatch(INK_FILL);
    expect(subscribed.className).not.toMatch(STATUS_CLASS);
    const subscribedClasses = subscribed.className;
    unmount();

    const second = render(row(contact(true)));
    // The two read apart by their word, and by more than a fill.
    const unsubscribed = screen.getByText('Unsubscribed');
    expect(unsubscribed.className).not.toMatch(INK_FILL);
    expect(unsubscribed.className).not.toBe(subscribedClasses);
    expect(screen.queryByText('Subscribed')).toBeNull();
    second.unmount();

    render(
      <ul>
        <ProviderRow provider={{ id: 'example', configured: true }} wouldRun="example" />
      </ul>
    );
    const runs = screen.getByText('runs today');
    expect(runs.className).not.toMatch(INK_FILL);
    expect(runs.className).not.toMatch(STATUS_CLASS);
  });

  it('writes the letter on every vendor mark in black or white, whichever reaches 4.5 to 1', () => {
    const luminance = (hex) => {
      const [r, g, b] = [1, 3, 5]
        .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (one, other) => {
      const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    };
    // The formula, checked against two pairs that are known.
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#FFFFFF')).toBeCloseTo(4.54, 1);

    for (const [id, brand] of Object.entries(BRANDS)) {
      for (const fill of [brand.color, brand.onDark ?? brand.color]) {
        const ink = markInk(fill);
        expect(['#000000', '#FFFFFF'], `${id} on ${fill}`).toContain(ink);
        expect(contrast(ink, fill), `${id}: ${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // The three letters that were under the line when every letter was white.
    expect(contrast('#FFFFFF', BRANDS.nvidia.color)).toBeLessThan(4.5);
    expect(markInk(BRANDS.nvidia.color)).toBe('#000000');
    expect(markInk(BRANDS.gemini.color)).toBe('#000000');
    expect(markInk(BRANDS.anthropic.color)).toBe('#000000');

    // The badge hands both letter colours to its mark, one for each theme.
    // A brand with no logo file, so its mark is still the letter.
    const { container } = render(<IntegrationBadge id="perplexity" />);
    const pill = container.querySelector('[data-brand="perplexity"]');
    expect(pill.style.getPropertyValue('--brand-ink')).toBe(markInk(BRANDS.perplexity.color));
    expect(pill.style.getPropertyValue('--brand-ink-dark')).toBe(markInk(BRANDS.perplexity.color));
    const mark = pill.querySelector('[aria-hidden="true"]');
    expect(mark.className).toMatch(/text-\(color:--brand-ink\)/);
    expect(mark.className).toMatch(/dark:text-\(color:--brand-ink-dark\)/);
    expect(mark.className).not.toMatch(/text-(?:white|black)/);
  });

  it('shows an email in one frame: white, and with an empty sandbox', () => {
    render(<EmailFrame title="Email preview" html="<p>A made-up email.</p>" />);
    const frame = screen.getByTitle('Email preview');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toBe('<p>A made-up email.</p>');
    for (const file of ['IssueDetail.jsx', 'NewsletterPublished.jsx']) {
      const source = fs.readFileSync(
        path.resolve(__dirname, 'components/admin/newsletter', file),
        'utf8'
      );
      expect(source, file).toMatch(/<EmailFrame /);
      expect(source, file).not.toMatch(/<iframe/);
    }
  });

  it('takes the colours of the two older charts from the shared chart file, and writes none there', () => {
    for (const file of ['pages/admin/AIEngineUsageTab.jsx', 'components/admin/cost/AzureTab.jsx']) {
      const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
      expect(source, file).toMatch(/from '@\/components\/admin\/shared\/chartTheme'/);
      expect(source, file).not.toMatch(/const CHART_\w+\s*=/);
      // Their bars and axes were the grey, under a name that said ink.
      expect(source, file).not.toMatch(/CHART_INK/);
    }
    expect(CHART_GREY).toBe('hsl(var(--muted-foreground))');
    expect(CHART_INK).toBe('hsl(var(--foreground))');
  });

  it('leaves tick boxes and sliders to the one portal rule: no admin file names an accent class', () => {
    const files = [
      'components/admin/FrameworkReviewBoard.jsx',
      'components/admin/published/PrePublishModal.jsx',
      'pages/admin/RehostImagesPanel.jsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
      expect(source, file).not.toMatch(/(?<![\w-])accent-(?!foreground)[a-z]/);
    }
  });
});
