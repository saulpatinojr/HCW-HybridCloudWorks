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
 * share it; `?contentId=` on the URL names the document so a reload comes
 * back to it. The configuration is loaded once for the formats Start offers
 * and the Voice tab edits.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { useSearchParams } from 'react-router';
import { Flame, Loader2 } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import { getJSON } from '@/lib/api';
import HubTabs from '@/components/admin/HubTabs';
import PageHeader from '@/components/admin/shared/PageHeader';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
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

/**
 * Whether the document the address names has to be read: it is named, and
 * it is not the one already on screen, and no unsaved edits would be lost.
 */
export function needsLoad({ addressId, contentId, doc, dirty }) {
  if (!addressId) return false;
  if (addressId === contentId) return !doc;
  return !dirty;
}

/**
 * Whether the session may write `id` into the address. It may not while a
 * read this Page started is still running for an address the owner has
 * since left (Back or Forward during the read): that read must not move the
 * address back. Every other write (a save, a new document) goes through.
 */
export function mayMirror(read, id) {
  return !(read.inFlight && id === read.asked && read.address !== read.asked);
}

/**
 * Reads the document the address names, by `needsLoad`. It looks again
 * whenever the address changes, and also when a read finishes or unsaved
 * edits are saved: an address change that had to wait for either (edit one
 * document, Open another, then save) is then acted on, not lost.
 *
 * It asks once per address: a read that failed (a deleted or wrong
 * `?contentId=`) leaves its error on the page and is not asked again until
 * the address changes, so a failure cannot turn into a loop of requests.
 *
 * It returns a ref to what it asked for and the address now, which the
 * Page's `onContentId` reads through `mayMirror` when a read writes back.
 */
export function useAddressedDocument({ authReady, addressId, session }) {
  const { contentId, doc, loading, loadDoc } = session;
  // Unsaved document edits, or a new brief the owner has typed into.
  const dirty = session.unsaved ?? session.dirty;
  const readRef = useRef({ asked: '', inFlight: false, address: '' });
  // Before the read below, and before any write-back a read makes.
  useLayoutEffect(() => {
    readRef.current.address = addressId;
  }, [addressId]);
  useEffect(() => {
    const read = readRef.current;
    if (!authReady || loading || addressId === read.asked) return;
    if (!needsLoad({ addressId, contentId, doc, dirty })) return;
    read.asked = addressId;
    read.inFlight = true;
    Promise.resolve(loadDoc(addressId)).finally(() => {
      read.inFlight = false;
    });
    // `doc` and `contentId` change only through a read, which `loading`
    // already covers; `loadDoc` is the session's own and stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, addressId, loading, dirty]);
  return readRef;
}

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

  const setParams = useCallback(
    (changes) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  // Filled in below by useAddressedDocument; read only when a document is
  // written back, after this render.
  const addressRead = useRef(null);
  const session = useForgeSession({
    initialContentId: searchParams.get('contentId') || '',
    onContentId: (id) => {
      const read = addressRead.current?.current;
      if (!read || mayMirror(read, id)) setParams({ contentId: id || '' });
    },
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

  // The document the address names is the one on screen: on arrival (a
  // bookmark, a reload), and whenever `?contentId=` changes while the Page
  // stays open (the Queue's Open, Back and Forward). Until #1951 only the
  // first was true: the session read the address once, so Open changed the
  // address and left the Draft tab empty. Unsaved edits are never dropped
  // for an address change; that document stays until it is saved.
  const readRef = useAddressedDocument({
    authReady,
    addressId: searchParams.get('contentId') || '',
    session,
  });
  useLayoutEffect(() => {
    addressRead.current = readRef;
  }, [readRef]);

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
        label="Forge Studio"
      >
        <div className="pt-4">{panel}</div>
      </HubTabs>
    </div>
  );
}
