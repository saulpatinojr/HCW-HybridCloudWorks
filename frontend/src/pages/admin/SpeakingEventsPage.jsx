/**
 * Speaking Events Hub (route `/admin/speaking`) — sessions from
 * Sessionize, enriched and published from here; the Spotlight hub the
 * Ambassador hub imports speaking evidence from (ADR 0033 §5).
 *
 * A tab per duty, at the Newsletter Hub's standard (#573, #578;
 * components/admin/speaking-events):
 *
 *   Upcoming    sessions today or later, with Enrich / Edit / Delete, search
 *               and a status filter
 *   Past        delivered sessions, with slides and event links, still editable
 *   Events to   other people's events with an open call for speakers, read by
 *   apply to    the server from the Community Days directory, with the
 *               owner's status, costs, notes and a rough acceptance estimate,
 *               and a small calendar that marks clashes with the owner's own
 *               talks (#1823; the tab reads its own list while it is open)
 *   Sources     Sessionize (last read, what a sync would change, Sync) and
 *               manual entries (Manual Entry)
 *   Publishing  the public snapshot, what a publish would write, Publish
 *   Settings    the Sessionize speaker ID (read here, saved on the Integrations
 *               Hub's Sessionize card), the speaker profile, the display rules
 *
 * Deep links are `?tab=`; an unknown id, or one naming a tab's content, lands
 * where that content is (speaking-events/tabs.js). `?talk=<stored id>` opens
 * that talk's edit form, and its pieces in the Pipeline, on the tab its date
 * puts it on (speaking-events/linkedTalk.js, #1886).
 *
 * The state that Upcoming, Past and Sources share lives on this page: the
 * Sessionize read, the stored overrides, the override editor and the sync.
 * So switching tabs never refetches, and a form opened on Upcoming is still
 * open on Sources. Each read is generation-guarded and each write has an
 * in-flight guard; each tab shows the loading and error state of only the
 * reads it uses, and the header and tab bar always render. The two
 * confirmations the editor asks for — delete, and discard unsaved edits —
 * render here with the shared ConfirmModal.
 *
 * NOT MOVED SERVER-SIDE (yet). #573 proposes reading Sessionize from the API
 * rather than the browser. The browser still fetches the public Sessionize
 * JSON, as the Integrations Hub's Sessionize test does.
 */

import React, { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Mic } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById, satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { EVENTS_MIN_ROLE } from '@/pages/admin/events/eventsModel';
import ConfirmModal from '@/components/admin/ConfirmModal';
import PageHeader from '@/components/admin/shared/PageHeader';
import { TABS, resolveTab } from '@/components/admin/speaking-events/tabs';
import { PastTab, UpcomingTab, canListRows } from '@/components/admin/speaking-events/SessionsTab';
import ApplyTab from '@/components/admin/speaking-events/ApplyTab';
import SourcesTab from '@/components/admin/speaking-events/SourcesTab';
import PublishingTab from '@/components/admin/speaking-events/PublishingTab';
import SettingsTab from '@/components/admin/speaking-events/SettingsTab';
import useEventEditor, {
  DELETE_CONFIRM,
  DISCARD_CONFIRM,
} from '@/components/admin/speaking-events/useEventEditor';
import { mergedDirectoryIds, talkEntry } from '@/components/admin/speaking-events/eventDuplicates';
import useFutureEventsSettings from '@/components/admin/speaking-events/useFutureEventsSettings';
import useSessionizeSync from '@/components/admin/speaking-events/useSessionizeSync';
import {
  useSessionizeEvents,
  useStoredEvents,
} from '@/components/admin/speaking-events/useSpeakingData';
import { formatShortDate, mergeEvents } from '@/components/admin/speaking-events/eventModel';
import useLinkedTalk from '@/components/admin/speaking-events/linkedTalk';
import { LINK_PARAMS } from '@/lib/itemLinks';

/** Added to the delete question when the entry stands for a directory event. */
const UNMERGES =
  'It was merged with a Community Days event, so what is saved for that event shows again.';

const PANELS = {
  upcoming: UpcomingTab,
  past: PastTab,
  apply: ApplyTab,
  sources: SourcesTab,
  publishing: PublishingTab,
  settings: SettingsTab,
};

/**
 * The "How this works" lines. Kept short enough to fit a small phone without
 * scrolling (#1951); each tab says the rest behind its own question marks.
 */
const HELP = [
  'Sync from Sessionize, on Sources, makes a stored row for each event so you can enrich it.',
  'Enrich a row with its status, sessions, slides, recording and evidence links; the Ambassador Page imports them as evidence.',
  'Future Events lists other events with an open call for speakers. An estimate of the chance of acceptance is made only when you press Estimate.',
  'Only rows with Show on site ticked are public. Visitors see changes after Publish snapshot on the Publishing tab.',
];

export default function SpeakingEventsPage() {
  const { authReady } = useAuthReady();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));

  const sessionize = useSessionizeEvents();
  const stored = useStoredEvents(authReady);
  const role = useAdminRole();
  // The owner alone has events; a new talk of theirs gets its event made (#2228).
  const editor = useEventEditor(stored, { isOwner: satisfiesRole(role, EVENTS_MIN_ROLE) });
  const sync = useSessionizeSync(sessionize, stored);
  const settings = useFutureEventsSettings(authReady);
  const rows = useMemo(
    () => mergeEvents(sessionize.data, stored.data),
    [sessionize.data, stored.data]
  );

  const setTab = (id) => {
    if (id !== activeTab) setSearchParams({ tab: id });
  };
  const talkId = searchParams.get(LINK_PARAMS.talk);
  const showTalkTab = useCallback(
    (tab) => {
      if (tab !== activeTab) setSearchParams({ tab, [LINK_PARAMS.talk]: talkId });
    },
    [activeTab, setSearchParams, talkId]
  );
  const clearTalkLink = useCallback(
    () =>
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete(LINK_PARAMS.talk);
        return next;
      }),
    [setSearchParams]
  );
  useLinkedTalk({
    clearLink: clearTalkLink,
    talkId,
    listable: canListRows(sessionize, stored),
    rows,
    editor,
    showTab: showTalkTab,
  });
  const ActivePanel = PANELS[activeTab];
  // Named in the question, because two rows can look alike (duplicate entries).
  const deleting = stored.data?.find((row) => row._docId === editor.pendingDelete);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Mic}
        description={
          <>
            Sessions from <strong>Sessionize</strong>, with their ID, name and date. Use{' '}
            <strong>Enrich</strong> to add a status, sessions, an image and links.
          </>
        }
        help={HELP}
      />

      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={setTab}
        idPrefix="speaking-events"
        label={navItemById('speaking').label}
      >
        <ActivePanel
          data={{ sessionize, stored, rows }}
          editor={editor}
          sync={sync}
          settings={settings}
        />
      </HubTabs>

      <ConfirmModal
        open={Boolean(editor.pendingDelete)}
        title={DELETE_CONFIRM.title}
        description={
          deleting
            ? `“${talkEntry(deleting).title}”${deleting.date ? `, ${formatShortDate(deleting.date)}` : ''}. ${DELETE_CONFIRM.description}${mergedDirectoryIds([deleting]).size > 0 ? ` ${UNMERGES}` : ''}`
            : DELETE_CONFIRM.description
        }
        confirmLabel="Delete"
        onConfirm={editor.confirmRemove}
        onCancel={editor.cancelConfirm}
      />
      <ConfirmModal
        open={editor.pendingDiscard}
        title={DISCARD_CONFIRM.title}
        description={DISCARD_CONFIRM.description}
        confirmLabel="Discard changes"
        onConfirm={editor.confirmDiscard}
        onCancel={editor.cancelConfirm}
      />
    </div>
  );
}
