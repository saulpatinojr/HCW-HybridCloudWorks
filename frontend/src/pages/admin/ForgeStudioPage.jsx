/**
 * Forge Studio (/admin/forge-studio) — the creative workspace (ADR 0033 §7
 * slice 2; the configuration form it grew from is Blog Machine T-604).
 *
 * Five tabs (components/admin/forge-studio/tabs.js), selected by `?tab=`:
 *   Start            how a piece begins: idea, template, existing content,
 *                    URL, blank
 *   Brief            the creative brief, kind and idea origin
 *   Draft            the document, the forge job that writes the first
 *                    draft, the editable text and the AI actions
 *   Finish           where it goes next: Drafts, review, Editor, Publish,
 *                    Social Hub, Image Prompts, Listen & Learn
 *   Queue            the Forge Studio Queue: many URLs, their "From a URL"
 *                    fields completed singly or in bulk, each sent into
 *                    the forge-from-url job with its brief
 *   Voice & profile  the forge's configuration, moved here whole
 *
 * The session (useForgeSession) is held here so the four workspace tabs
 * share it; `?contentId=` on the URL names the document, so a reload comes
 * back to it and the Queue's Open, Back and Forward open the one named,
 * unless that would replace work not yet saved (#2064). The configuration is loaded once for the formats Start offers
 * and the Voice tab edits.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { useSearchParams } from 'react-router';
import { Flame, Loader2 } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import { getJSON } from '@/lib/api';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById } from '@/config/adminNav';
import PageHeader from '@/components/admin/shared/PageHeader';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import StartTab from '@/components/admin/forge-studio/StartTab';
import BriefTab from '@/components/admin/forge-studio/BriefTab';
import DraftTab from '@/components/admin/forge-studio/DraftTab';
import FinishTab from '@/components/admin/forge-studio/FinishTab';
import QueueTab from '@/components/admin/forge-studio/QueueTab';
import VoiceProfileTab from '@/components/admin/forge-studio/VoiceProfileTab';
import { TABS, resolveTab } from '@/components/admin/forge-studio/tabs';
import { useForgeQueue } from '@/components/admin/forge-studio/useForgeQueue';
import { useForgeSession } from '@/components/admin/forge-studio/useForgeSession';

/**
 * The "How this works" lines. Kept short enough to fit a small phone without
 * scrolling (#1951); each tab's own cards say the rest behind their question
 * marks.
 */
const HELP = [
  'Start: pick how a piece begins. An idea, a format, a piece already in the pipeline, a URL, or nothing at all.',
  'Brief: say what it is for and who reads it. Draft: the document is made on the Drafts page, then the forge writes and grades the first draft.',
  'Finish: send it to review or hand it to another Page. Queue: forge several URLs at once.',
  'Voice & profile: the voice the forge writes in, its guardrails and the publish threshold.',
];

/** The Voice & profile panel: the configuration read, its failure, or the form. */
function VoicePanel({ config, configError, onRetry, onConfig }) {
  if (configError) {
    return (
      <EmptyState
        variant="error"
        title="The forge configuration could not be read"
        description={configError}
        onRetry={onRetry}
      />
    );
  }
  if (!config) {
    return (
      <div
        className="flex items-center justify-center py-12"
        role="status"
        aria-label="Loading configuration"
      >
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return <VoiceProfileTab config={config} onConfig={onConfig} />;
}

/** The header's status line: the open document, else the brief in progress. */
function SessionStatus({ session }) {
  if (session.doc) {
    return (
      <>
        <span className="text-muted-foreground">Working on</span>
        <span className="font-medium">{session.text.title || 'Untitled'}</span>
        <StatusBadge content={session.doc} size="xs" />
      </>
    );
  }
  return <span className="text-muted-foreground">Brief in progress: {session.title}</span>;
}

/** What a held-back open says, by why it was held (forgeSessionActions.js). */
const HELD_WORDS = Object.freeze({
  unsaved:
    'You have changes that are not saved, so the other document was not opened. Save or discard your changes to open the other document.',
  busy: 'The other document opens when the step under way finishes.',
});

/**
 * Says so when the URL names a document the session did not open, because
 * that would have replaced work not yet saved, or a step is under way
 * (#2064). Throwing the changes away is the owner's choice, on its own button.
 */
function HeldNotice({ session }) {
  const { opening } = session;
  if (opening?.status !== 'held') return null;
  return (
    <div
      role="status"
      data-testid="forge-open-held"
      className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${toneClasses('warn').box}`}
    >
      <span className="min-w-0 flex-1">{HELD_WORDS[opening.reason] || HELD_WORDS.unsaved}</span>
      {opening.reason === 'unsaved' && (
        <Button size="sm" variant="outline" onClick={session.discardAndOpen}>
          Discard my changes and open it
        </Button>
      )}
    </div>
  );
}

/**
 * The Forge Studio page (see the header): its tabs, chosen by `?tab=`, over one
 * forge session whose content id is kept in the address.
 */
export default function ForgeStudioPage() {
  const { authReady } = useAuthReady();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(null);

  // Each change builds on the last one written, not on the address this
  // render saw: Start clears `contentId` and then changes the tab in the same
  // click, and building both from the old address put the old document's id
  // back, which the session would then open over the new start (#2064).
  const latestParams = useRef(searchParams);
  useLayoutEffect(() => {
    latestParams.current = searchParams;
  }, [searchParams]);
  const setParams = useCallback(
    (changes) => {
      const next = new URLSearchParams(latestParams.current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      latestParams.current = next;
      setSearchParams(next);
    },
    [setSearchParams]
  );

  // The session follows `?contentId=`: it opens the document the URL names on
  // arrival and whenever the URL changes (Open, Back, Forward), and holds back
  // when that would replace work not yet saved (#2064).
  const session = useForgeSession({
    address: searchParams.get('contentId') || '',
    enabled: authReady,
    onContentId: (id) => setParams({ contentId: id || '' }),
  });
  const queue = useForgeQueue({ enabled: authReady });

  const loadConfig = useCallback(() => {
    getJSON('getForgeConfig')
      .then((answer) => {
        setConfig(answer);
        setConfigError(null);
      })
      .catch((err) => setConfigError(err?.message || 'Failed to load forge configuration.'));
  }, []);

  useEffect(() => {
    if (!authReady) return;
    loadConfig();
  }, [authReady, loadConfig]);

  const setTab = (id) => {
    if (id === activeTab) return;
    setParams({ tab: id });
  };

  const formats = config?.formats || [];

  const start = (mode, extras) => {
    session.start(mode, extras);
    setTab('brief');
  };

  const retryConfig = () => {
    setConfigError(null);
    loadConfig();
  };

  const openDocument = (contentId) => {
    setParams({ tab: 'draft', contentId });
  };

  const panels = {
    start: () => (
      <StartTab
        formats={formats}
        onStart={start}
        onQueueAdd={queue.add}
        onOpenQueue={() => setTab('queue')}
        queueCount={queue.items.filter((entry) => entry.status !== 'forged').length}
        queueBusy={Boolean(queue.busy)}
      />
    ),
    queue: () => (
      <QueueTab queue={queue} onOpenDocument={openDocument} onStart={() => setTab('start')} />
    ),
    brief: () => (
      <BriefTab
        session={session}
        formats={formats}
        onBack={() => setTab('start')}
        onNext={() => setTab('draft')}
      />
    ),
    draft: () => (
      <DraftTab
        session={session}
        formats={formats}
        onBrief={() => setTab('brief')}
        onFinish={() => setTab('finish')}
      />
    ),
    finish: () => (
      <FinishTab
        session={session}
        onDraft={() => setTab('draft')}
        onStart={() => {
          session.reset();
          setTab('start');
        }}
      />
    ),
    voice: () => (
      <VoicePanel
        config={config}
        configError={configError}
        onRetry={retryConfig}
        onConfig={setConfig}
      />
    ),
  };
  // Elements, not component types: a map of arrow components rebuilt each
  // render would remount the panel on every state change and lose its
  // local state (a notice, an AI result, the form being edited).
  const panel = panels[activeTab]();

  const headerStatus = session.doc || session.title ? <SessionStatus session={session} /> : null;

  return (
    // No width of its own: the Page fills the admin's content column (#1951).
    <div className="space-y-6">
      <PageHeader icon={Flame} status={headerStatus} help={HELP} />

      {session.error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {session.error}
        </div>
      )}
      <HeldNotice session={session} />
      {session.notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm ${toneClasses('ok').box}`}
        >
          {session.notice}
        </div>
      )}

      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={setTab}
        idPrefix="forge-studio"
        label={navItemById('forge-studio').label}
      >
        <div className="pt-4">{panel}</div>
      </HubTabs>
    </div>
  );
}
