/**
 * /admin/cert-tracker: the Cert tracker (#2436, T3; design:
 * docs/architecture/cert-tracker.md). The certifications the owner is
 * working on: the access they hold (vouchers, pre-approvals, courses) and
 * where each can be found again, the dates that matter, portal checks for
 * grants that show no expiry, and a light study log.
 *
 * PRIVATE. Owner only (super_admin) on every route, reads included; nothing
 * here is published (functions/src/lib/cert-tracker/no-leak.test.js) and no
 * agent key reaches it. NO VOUCHER CODE is stored: a voucher holds only
 * where its code is.
 *
 * Tabs (components/admin/cert-tracker/tabs.js), selected by `?tab=`: Queue,
 * Portal checks, Vouchers, Passed, Closed. `?tracker=<id>` opens one record
 * (the Dashboard box, the Calendar and the Telegram reminders link here that
 * way).
 *
 * Passed and Failed are never chosen in the form: **Mark as passed** and
 * **Record a fail** set them, each in its own dialog on a scheduled record. A
 * pass saves the certification on Certifications, hidden from the site.
 */
import React from 'react';
import { CalendarArrowDown, Lock, Plus, RefreshCw, Server, ShieldAlert } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import HubTabs from '@/components/admin/HubTabs';
import { TABS } from '@/components/admin/cert-tracker/tabs';
import EmptyState from '@/components/admin/shared/EmptyState';
import NoStorageYet from '@/components/admin/shared/NoStorageYet';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { navItemById, satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useAuthReady } from '@/hooks/useAuthReady';
import ExamsToMove from './certTracker/ExamsToMove';
import FailDialog from './certTracker/FailDialog';
import PassDialog from './certTracker/PassDialog';
import PortalChecks from './certTracker/PortalChecks';
import RecordForm from './certTracker/RecordForm';
import RecordView from './certTracker/RecordView';
import { ClosedList, PassedList, QueueList, VoucherList } from './certTracker/TrackerLists';
import { downloadTrackerIcs } from './certTracker/trackerIcs';
import {
  PRIVATE_BANNER,
  TRACKER_MIN_ROLE,
  latestToday,
  localToday,
} from './certTracker/trackerModel';
import { useTracker } from './certTracker/useTracker';
import { useTrackerDesk } from './certTracker/useTrackerDesk';

const HELP = [
  'One record per certification you are working on: earning it, or renewing it. Each holds its vouchers (any grant of access) and where each can be found again, its dates, and how studying is going.',
  'Never paste a voucher code here. Write where it is (the mailbox and folder, or the portal), and the code stays there. The server refuses text shaped like a code.',
  'Once an exam is booked (status Scheduled), the record shows Mark as passed and Record a fail. A pass saves the certification on Certifications, hidden from the site, and can start a record for its renewal.',
  'Queue lists what is open, nearest deadline first. Portal checks lists grants that only show in a vendor portal, so they never sink to the bottom.',
  'Download calendar file saves the hard deadlines to your own computer as an .ics file for any calendar app. It never includes where a voucher is or your notes.',
];

const SERVER_DEPLOY_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml';

function ServerNotUpdated({ onRetry }) {
  return (
    <EmptyState
      icon={Server}
      title="The server for this Page is not deployed yet"
      onRetry={onRetry}
      description={
        <>
          This Page is live, but the server it talks to is an older version without the Cert
          tracker, so nothing can be read or saved here. It works once the server deploy has run: in{' '}
          <a
            href={SERVER_DEPLOY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            the server deploy workflow (opens in a new tab)
          </a>
          , press Run workflow on the main branch, then approve the deployment. When it has
          finished, press Try again.
        </>
      }
    />
  );
}

function PrivateBanner() {
  return (
    <p
      role="note"
      className="flex items-center gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm font-medium text-foreground"
    >
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      {PRIVATE_BANNER}
    </p>
  );
}

function Alert({ children, tone = 'error' }) {
  const toneClass =
    tone === 'conflict'
      ? 'border-warn-border bg-warn-soft text-warn'
      : 'border-destructive/50 bg-destructive/10 text-destructive';
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${toneClass}`}
    >
      {children}
    </div>
  );
}

/** The list each tab draws. Portal checks acts on a voucher, so it takes more than the others. */
const TAB_LISTS = {
  queue: QueueList,
  vouchers: VoucherList,
  passed: PassedList,
  closed: ClosedList,
};

/** The open tab's list. */
function TabList({ tab, tracker, onSelect }) {
  const { items, today } = tracker;
  if (tracker.loading && items.length === 0) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (tab === 'portal-checks') {
    return (
      <PortalChecks
        items={items}
        today={today}
        onChecked={tracker.checkPortal}
        onOpen={onSelect}
        busy={tracker.busy}
      />
    );
  }
  const List = TAB_LISTS[tab] ?? QueueList;
  return (
    <List
      items={items}
      today={today}
      selectedId={tracker.current?.id ?? null}
      onSelect={onSelect}
    />
  );
}

/** What the right-hand column shows: the form, a record, or a prompt. */
function RecordPane({ tracker, desk }) {
  const { current, busy } = tracker;
  if (desk.form) {
    return (
      <RecordForm
        mode={desk.mode}
        form={desk.form}
        onChange={desk.changeForm}
        onSubmit={desk.submit}
        onCancel={desk.cancelForm}
        busy={busy}
        storedStatus={desk.mode === 'edit' ? (current?.status ?? null) : null}
        // The server's day when it has answered; this computer's until then.
        today={tracker.today || localToday()}
        keepsExam={tracker.keepsExam}
      />
    );
  }
  if (current) {
    return (
      <RecordView
        // Once per record, so what was typed for one draft or spark never shows on another.
        key={current.id}
        item={current}
        voucherId={desk.voucherId}
        onEdit={desk.startEdit}
        onDelete={desk.askDelete}
        onResult={desk.askResult}
        onAddSpark={tracker.addSpark}
        onRemoveSpark={tracker.removeSpark}
        busy={busy}
      />
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      {tracker.opening ? 'Opening…' : 'Choose a record to read it, or press New record.'}
    </p>
  );
}

function HeaderActions({ tracker, desk, blocked }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={desk.startNew} disabled={blocked} className="gap-1">
        <Plus className="h-4 w-4" aria-hidden="true" /> New record
      </Button>
      {desk.tab === 'queue' && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => downloadTrackerIcs(tracker.items)}
          disabled={blocked || tracker.loading}
          className="gap-1"
        >
          <CalendarArrowDown className="h-4 w-4" aria-hidden="true" /> Download calendar file
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={tracker.reload}
        disabled={tracker.loading}
        className="gap-1"
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
      </Button>
    </div>
  );
}

/** What went wrong with the last read or save, above the lists. */
function Problems({ tracker, onReload }) {
  return (
    <>
      {tracker.error && <Alert>{tracker.error}</Alert>}
      {tracker.conflict && (
        <Alert tone="conflict">
          <span>
            {tracker.conflict} Your changes are still in the form; copy anything you want to keep
            before reloading.
          </span>
          <Button size="sm" variant="outline" onClick={onReload}>
            Reload latest
          </Button>
        </Alert>
      )}
      {!tracker.complete && (
        <Alert tone="conflict">
          Only the first records could be read; the lists may be missing some.
        </Alert>
      )}
    </>
  );
}

const RESULT_DIALOGS = { pass: PassDialog, fail: FailDialog };

/** Mark as passed or Record a fail, on the record on screen. */
function ResultQuestion({ tracker, desk }) {
  const Result = RESULT_DIALOGS[desk.result];
  if (!Result) return null;
  return (
    <Result
      item={tracker.current}
      today={latestToday(tracker.today)}
      onSend={(body) => tracker.recordResult(desk.result, body)}
      onClose={desk.closeResult}
      onReload={desk.reloadLatest}
    />
  );
}

function Questions({ desk }) {
  return (
    <>
      <ConfirmModal
        open={desk.askingDelete}
        title="Delete this record?"
        description="The record, its vouchers, sparks and change log are removed from the tracker. The Certifications page and any draft are not touched. This cannot be undone from this page."
        confirmLabel="Delete"
        destructive
        onConfirm={desk.confirmDelete}
        onCancel={desk.stopAsking}
      />
      <ConfirmModal
        open={desk.askingDiscard}
        title="Discard what you typed?"
        description="The form has changes that are not saved. Leave it and lose them?"
        confirmLabel="Discard"
        onConfirm={desk.confirmDiscard}
        onCancel={desk.stopAsking}
      />
    </>
  );
}

/** The tabs and lists, or what stands in the way of reading them. */
function DeskBody({ tracker, desk }) {
  if (tracker.serverMissing) return <ServerNotUpdated onRetry={tracker.reload} />;
  if (tracker.notProvisioned) {
    return (
      <NoStorageYet
        title="The Cert tracker has no storage yet"
        keeps="The tracker keeps its records"
        container="cert_tracker"
        onRetry={tracker.reload}
      />
    );
  }
  return (
    <HubTabs
      tabs={TABS}
      active={desk.tab}
      onSelect={desk.setTab}
      idPrefix="cert-tracker"
      label={navItemById('cert-tracker').label}
    >
      <div className="space-y-4">
        <Problems tracker={tracker} onReload={desk.reloadLatest} />
        {desk.tab === 'queue' && tracker.keepsExam && (
          <ExamsToMove onMoved={tracker.reload} onOpen={desk.select} />
        )}
        <div className="grid gap-4 lg:grid-cols-[minmax(18rem,24rem)_1fr]">
          <TabList tab={desk.tab} tracker={tracker} onSelect={desk.select} />
          <div className="min-w-0">
            <RecordPane tracker={tracker} desk={desk} />
          </div>
        </div>
      </div>
    </HubTabs>
  );
}

function TrackerDesk() {
  const { authReady } = useAuthReady();
  const tracker = useTracker({ authReady });
  const desk = useTrackerDesk({ tracker, authReady });
  const blocked = tracker.serverMissing || tracker.notProvisioned;
  return (
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={<HeaderActions tracker={tracker} desk={desk} blocked={blocked} />}
      />
      <PrivateBanner />
      <DeskBody tracker={tracker} desk={desk} />
      <Questions desk={desk} />
      <ResultQuestion tracker={tracker} desk={desk} />
    </div>
  );
}

export default function CertTrackerPage() {
  const role = useAdminRole();
  // A missing role (no provider above, as in a test) says nothing; the API still answers for itself.
  const allowed = role === null || satisfiesRole(role, TRACKER_MIN_ROLE);
  if (allowed) return <TrackerDesk />;
  return (
    <div className="space-y-6">
      <SharedPageHeader help={HELP} />
      <PrivateBanner />
      <EmptyState
        icon={ShieldAlert}
        title="The Cert tracker is the owner's alone"
        description="Ask the owner if you need access."
      />
    </div>
  );
}
