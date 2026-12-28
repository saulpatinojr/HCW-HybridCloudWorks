/**
 * Speaking Events Hub (route `/admin/speaking`) — sessions from
 * Sessionize, enriched and published from here; the Spotlight hub the
 * Ambassador hub imports speaking evidence from (ADR 0033 §5).
 *
 * A tab per duty, at the Newsletter hub's standard (#573, #578;
 * components/admin/speaking-events):
 *
 *   Coming up   talks today or later, with Edit and Delete, search and a
 *               status filter
 *   Past        delivered sessions, with slides and event links, still editable
 *   Events to   other people's events with an open call for speakers, read by
 *   apply to    the server from the Community Days directory, with the
 *               owner's status, costs, notes and a rough acceptance estimate,
 *               and a small calendar that marks clashes with the owner's own
 *               talks (#1823; the tab reads its own list while it is open)
 *   Sources     Sessionize (last read, what a sync would change, Sync) and
 *               manual entries (Add a talk)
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

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useAuthReady } from '@/hooks/useAuthReady';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById, satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { EVENTS_MIN_ROLE } from '@/pages/admin/events/eventsModel';
import ConfirmModal from '@/components/admin/ConfirmModal';
import PageHeader from '@/components/admin/shared/PageHeader';
import { TABS, resolveTab } from '@/components/admin/speaking-events/tabs';
import { PastTab, UpcomingTab, canListRows } from '@/components/admin/speaking-events/SessionsTab';
import EventForm from '@/components/admin/speaking-events/EventForm';
import { allLanded } from '@/components/admin/speaking-events/TabParts';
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
  'Update from Sessionize adds the talks listed there and fills empty fields. It never changes what you wrote.',
  'Edit a talk to add its status, sessions, slides, recording and proof. The Ambassador page can use them.',
  'Events to apply to lists other events that take talk proposals now. A guess at your chance is made only when you press Estimate.',
  'Visitors see only the talks you switched on, once you press Publish.',
];

/**
 * Opening the form starts at its top with the focus on its title; closing it
 * goes back to where the list was, and to the button that opened it.
 */
function useFormPlace(open) {
  const formRef = useRef(null);
  const back = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const scroller = document.getElementById('admin-main');
    back.current = { from: document.activeElement, top: scroller?.scrollTop ?? 0 };
    if (scroller) scroller.scrollTop = 0;
    formRef.current?.querySelector('h1')?.focus({ preventScroll: true });
    return () => {
      const { from, top } = back.current;
      if (scroller) scroller.scrollTop = top;
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, [open]);
  return formRef;
}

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

  // The form takes the page. The list behind it stays as it was, so closing the
  // form is back at the same row, search and scroll. On Events to apply to the
  // form opens in the row itself (ManualRows.jsx).
  const formOpen = editor.isOpen && activeTab !== 'apply';
  const formRef = useFormPlace(formOpen);
  const addTalk = () => {
    if (activeTab === 'apply') setTab('upcoming');
    editor.openManual();
  };
  const reads = [sessionize, stored];
  const updateFromSessionize = () => {
    setTab('sources');
    sync.sync();
  };

  return (
    <>
      {formOpen && (
        <div ref={formRef}>
          <EventForm editor={editor} wide />
        </div>
      )}
      <div className="space-y-6" hidden={formOpen}>
        <PageHeader
          help={HELP}
          actions={
            <>
              <Button onClick={addTalk}>Add a talk</Button>
              <Button
                variant="outline"
                onClick={updateFromSessionize}
                disabled={sync.syncing || !allLanded(reads)}
              >
                {sync.syncing && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Update from Sessionize
              </Button>
            </>
          }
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
      </div>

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
        confirmLabel="Leave without saving"
        onConfirm={editor.confirmDiscard}
        onCancel={editor.cancelConfirm}
      />
    </>
  );
}
