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
import React from 'react';
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toneClasses } from '@/lib/status';
import { DeveloperSecretReveal } from '@/components/admin/ai-engine/DeveloperApiTab';
import { McpServerCard } from '@/components/admin/ai-engine/McpTab';
import PlaygroundTab from '@/components/admin/ai-engine/PlaygroundTab';
import {
  ProviderCard,
  ProviderIcon,
  StatusBadge as KeyStatusBadge,
} from '@/components/admin/ai-engine/ServicesTab';
import { TaskRowHeader } from '@/components/admin/ai-engine/TasksTab';
import { UpkeepLine } from '@/components/admin/ambassador/ProgramParts';
import { ProgramCard } from '@/components/admin/ambassador/ProgramsTab';
import { ProgramSettingsRow } from '@/components/admin/ambassador/SettingsTab';
import StagePanel from '@/components/admin/interviews/StagePanel';
import { STATUS_STYLES } from '@/components/admin/labs/labsView';
import { AgentCard, StatusBadge as JobStatusBadge } from '@/components/admin/labs/shared';
import ChapterRow from '@/components/admin/listen-and-learn/ChapterRow';
import RegenerationNotice from '@/components/admin/listen-and-learn/RegenerationNotice';
import { IssueCard } from '@/components/admin/newsletter/IssueList';
import {
  StatusBadge as ResendStatusBadge,
  statusVariant,
} from '@/components/admin/newsletter/settings/resendShared';
import { LiveLine, Sparkline } from '@/components/admin/recording-hub/DistributionTab';
import RecordingSettingsTab from '@/components/admin/recording-hub/SettingsTab';
import {
  ScriptThisButton,
  StatusBadge as TranscriptStatusBadge,
} from '@/components/admin/recording-hub/shared';
import { RankedList } from '@/components/admin/recording-hub/StatsTab';
import { ManualPaste } from '@/components/admin/recording-hub/uploadForms';
import {
  CHART_GREY,
  CHART_INK,
  CHART_TICK,
  CHART_TOOLTIP,
  CHART_TOOLTIP_ITEM,
} from '@/components/admin/shared/chartTheme';

vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

/** A class that carries one of the three state colours. */
const STATUS_CLASS = /(?:text|bg|border|ring)-(?:ok|warn|bad)(?![\w])/;

/** A class that fades what it is on: `opacity-80`, or a text colour cut down (`text-bad/70`). */
const FADING = /(?<![\w:-])opacity-\d|text-[a-z-]+\/\d/;

/** A class that names a Tailwind palette colour, such as `bg-blue-100` or `dark:text-rose-300`. */
const PALETTE =
  /-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/;

/** A picture character (an emoji), which brings its own colours with it. */
const PICTURE_CHARACTER = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F2FF}\u{2B50}]/u;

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
      hasRefreshToken: true,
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

    inRouter(<RecordingSettingsTab hub={hub('disconnected')} />);
    const off = screen.getByText('Not connected').closest('div');
    expect(off.className).not.toMatch(STATUS_CLASS);
    // The two states do not share an icon.
    expect(off.querySelector('svg').getAttribute('class')).not.toBe(connectedIcon);
  });
});

describe('Labs: a job and an agent say their state in a word, with one tone each', () => {
  it('gives every job status its tone: waiting and cancelled grey, running a warning', () => {
    const edgeAndText = (tone) => `${toneClasses(tone).border} ${toneClasses(tone).text}`;
    expect(STATUS_STYLES.succeeded).toBe(edgeAndText('ok'));
    expect(STATUS_STYLES.claimed).toBe(edgeAndText('warn'));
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

  it('draws an agent as Online (ok) or Offline (bad) in words, with the same grey icon', () => {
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
    expect(screen.getByText('Online')).toHaveClass(
      toneClasses('ok').text,
      toneClasses('ok').border
    );
    const icon = container.querySelector('svg');
    expect(icon).toHaveClass('text-muted-foreground');
    expect(classesIn(container)).not.toMatch(FADING);
    unmount();

    const offline = render(
      <AgentCard agent={agent(new Date(now - 86400000).toISOString())} now={now} />
    );
    expect(screen.getByText('Offline')).toHaveClass(
      toneClasses('bad').text,
      toneClasses('bad').border
    );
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

  it('marks a disabled program with a dashed edge and the word, never by fading it', () => {
    const { unmount } = inRouter(card(program({ enabled: false })));
    const off = screen.getByTestId('program-card');
    expect(off).toHaveClass('border-dashed');
    expect(classesIn(off)).not.toMatch(/(?<![\w:-])opacity-\d/);
    expect(within(off).getByText('Disabled')).toBeInTheDocument();
    expect(within(off).getByText('Disabled').closest('[class]').className).not.toMatch(
      STATUS_CLASS
    );
    expect(classesIn(off)).not.toMatch(PALETTE);
    unmount();

    inRouter(card(program()));
    const on = screen.getByTestId('program-card');
    expect(on).not.toHaveClass('border-dashed');
    expect(within(on).queryByText('Disabled')).toBeNull();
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
            applicationStatus=""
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
    expect(enabled.className).not.toMatch(STATUS_CLASS);
    expect(enabled.className).not.toMatch(FADING);
    const enabledIcon = enabled.querySelector('svg').getAttribute('class');
    unmount();

    render(row(program({ enabled: false })));
    const disabled = screen.getByText('Disabled');
    expect(disabled.className).not.toMatch(STATUS_CLASS);
    expect(disabled.querySelector('svg').getAttribute('class')).not.toBe(enabledIcon);
    // The row itself is not faded either: its membership can still be a state.
    expect(disabled.closest('tr').className).not.toMatch(/(?<![w:-])opacity-d/);
    expect(screen.getByRole('button', { name: 'Re-enable' })).toBeInTheDocument();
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
