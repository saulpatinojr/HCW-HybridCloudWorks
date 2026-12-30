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
 * (the Dashboard box links here that way).
 *
 * The pass and fail actions, the Pipeline hand-off and the reminders are
 * T4; until then Passed and Failed cannot be chosen here.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  CalendarArrowDown,
  Database,
  Lock,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import HubTabs from '@/components/admin/HubTabs';
import EmptyState from '@/components/admin/shared/EmptyState';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { navItemById, satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useAuthReady } from '@/hooks/useAuthReady';
import { LINK_PARAMS } from '@/lib/itemLinks';
import { TABS, resolveTab } from '@/components/admin/cert-tracker/tabs';
import PortalChecks from './certTracker/PortalChecks';
import RecordForm from './certTracker/RecordForm';
import RecordView from './certTracker/RecordView';
import { ClosedList, PassedList, QueueList, VoucherList } from './certTracker/TrackerLists';
import {
  PRIVATE_BANNER,
  TRACKER_MIN_ROLE,
  emptyForm,
  formFromItem,
  isDirty,
  localToday,
  payloadFromForm,
} from './certTracker/trackerModel';
import { downloadTrackerIcs } from './certTracker/trackerIcs';
import { useTracker } from './certTracker/useTracker';

const HELP = [
  'One record per certification you are working on: earning it, or renewing it. Each holds its vouchers (any grant of access) and where each can be found again, its dates, and how studying is going.',
  'Never paste a voucher code here. Write where it is (the mailbox and folder, or the portal), and the code stays there. The server refuses text shaped like a code.',
  'Queue lists what is open, nearest deadline first. Portal checks lists grants that only show in a vendor portal, so they never sink to the bottom.',
  'Download calendar file saves the hard deadlines to your own computer as an .ics file for any calendar app. It never includes where a voucher is or your notes.',
];

const RUNS_URL = 'https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs';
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

function NoStorage({ onRetry }) {
  return (
    <EmptyState
      icon={Database}
      title="The Cert tracker has no storage yet"
      onRetry={onRetry}
      description={
        <>
          The tracker keeps its records in its own Cosmos DB container, <code>cert_tracker</code>,
          which is created by a Terraform apply. In{' '}
          <a href={RUNS_URL} target="_blank" rel="noopener noreferrer" className="underline">
            HCP Terraform (opens in a new tab)
          </a>
          , open the latest run for the main branch, check that it adds the{' '}
          <code>cert_tracker</code> container and changes or destroys nothing else, then confirm it.
          When it has applied, press Try again.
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

/** The open tab's list. */
function TabList({ tab, tracker, selectedId, onSelect }) {
  const props = { items: tracker.items, selectedId, onSelect };
  if (tracker.loading && tracker.items.length === 0) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (tab === 'portal-checks') {
    return (
      <PortalChecks
        items={tracker.items}
        today={tracker.today}
        onChecked={tracker.checkPortal}
        onOpen={onSelect}
        busy={tracker.busy}
      />
    );
  }
  if (tab === 'vouchers') return <VoucherList {...props} />;
  if (tab === 'passed') return <PassedList {...props} />;
  if (tab === 'closed') return <ClosedList {...props} />;
  return <QueueList {...props} today={tracker.today} />;
}

function Pane({ mode, form, setForm, tracker, today, onSubmit, onCancel, onEdit, onDelete }) {
  if (mode && form) {
    return (
      <RecordForm
        mode={mode}
        form={form}
        onChange={setForm}
        onSubmit={onSubmit}
        onCancel={onCancel}
        busy={tracker.busy}
        storedStatus={mode === 'edit' ? (tracker.current?.status ?? null) : null}
        today={today}
      />
    );
  }
  if (tracker.opening) return <p className="text-sm text-muted-foreground">Opening…</p>;
  if (tracker.current) {
    return (
      <RecordView
        item={tracker.current}
        onEdit={onEdit}
        onDelete={onDelete}
        onAddSpark={tracker.addSpark}
        onRemoveSpark={tracker.removeSpark}
        busy={tracker.busy}
      />
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      Choose a record to read it, or press New record.
    </p>
  );
}

/**
 * Back or Forward to another `?tracker=` while a form is open: the form is
 * ended first (asking when it has changes), so it is never left showing over
 * a different record. Worked out while drawing, when the link changes
 * (React's pattern for state that follows a value), not in an effect.
 */
function useFormFollowsLink({ linked, mode, editingId, dirty, setAsking, endForm }) {
  const [seenLink, setSeenLink] = useState(linked);
  if (linked === seenLink) return;
  setSeenLink(linked);
  if (!linked || !mode || linked === editingId) return;
  if (dirty) setAsking({ next: () => {} });
  else endForm();
}

function TrackerDesk() {
  const { authReady } = useAuthReady();
  const tracker = useTracker({ authReady });
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const [mode, setMode] = useState(null); // null | 'new' | 'edit'
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  // The record the edit form was opened on, as it was then: { id, etag, certificationId }.
  const [editing, setEditing] = useState(null);
  const [asking, setAsking] = useState(null); // null | 'delete' | { next }
  const dirty = useMemo(() => Boolean(form) && isDirty(form, original), [form, original]);
  // The server's day when it has answered; this computer's until then.
  const today = tracker.today || localToday();

  // `?tracker=<id>` opens that record, once per id.
  const linked = searchParams.get(LINK_PARAMS.tracker);
  const openedLink = useRef(null);
  const { open: openRecord } = tracker;
  useEffect(() => {
    if (!authReady || !linked || openedLink.current === linked) return;
    openedLink.current = linked;
    (async () => {
      await openRecord(linked);
    })();
  }, [authReady, linked, openRecord]);

  const setParam = (name, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(name, value);
    else next.delete(name);
    setSearchParams(next);
  };

  const endForm = () => {
    setMode(null);
    setForm(null);
    setOriginal(null);
    setEditing(null);
  };
  const guard = (next) => (dirty ? setAsking({ next }) : next());

  useFormFollowsLink({ linked, mode, editingId: editing?.id, dirty, setAsking, endForm });

  const startNew = () =>
    guard(() => {
      tracker.clearErrors();
      tracker.close();
      openedLink.current = null;
      setParam(LINK_PARAMS.tracker, null);
      const blank = emptyForm();
      setMode('new');
      setForm(blank);
      setOriginal(blank);
    });
  const startEdit = () => {
    const filled = formFromItem(tracker.current);
    const { id, etag, certificationId } = tracker.current;
    setEditing({ id, etag, certificationId });
    tracker.clearErrors();
    setMode('edit');
    setForm(filled);
    setOriginal(filled);
  };
  const select = (id) =>
    guard(() => {
      endForm();
      tracker.clearErrors();
      // The link follows the record on screen, so a reload opens the same one.
      openedLink.current = id;
      setParam(LINK_PARAMS.tracker, id);
      tracker.open(id);
    });

  const submit = async () => {
    const fields = payloadFromForm(form, mode === 'edit' ? editing : null);
    const saved =
      mode === 'new' ? await tracker.create(fields) : await tracker.update(fields, editing);
    if (saved) {
      endForm();
      if (mode === 'new' && saved.item?.id) {
        openedLink.current = saved.item.id;
        setParam(LINK_PARAMS.tracker, saved.item.id);
      }
    }
  };

  const answer = async () => {
    const asked = asking;
    setAsking(null);
    if (asked === 'delete') {
      const removed = await tracker.remove();
      if (removed) {
        openedLink.current = null;
        setParam(LINK_PARAMS.tracker, null);
      }
    } else {
      endForm();
      asked?.next?.();
    }
  };

  const reloadLatest = () => {
    const id = tracker.current?.id;
    tracker.clearErrors();
    endForm();
    if (id) tracker.open(id);
    tracker.reload();
  };

  const blocked = tracker.serverMissing || tracker.notProvisioned;

  return (
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={startNew} disabled={blocked} className="gap-1">
              <Plus className="h-4 w-4" aria-hidden="true" /> New record
            </Button>
            {activeTab === 'queue' && (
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
        }
      />
      <PrivateBanner />
      {tracker.serverMissing && <ServerNotUpdated onRetry={tracker.reload} />}
      {!tracker.serverMissing && tracker.notProvisioned && <NoStorage onRetry={tracker.reload} />}
      {!blocked && (
        <HubTabs
          tabs={TABS}
          active={activeTab}
          onSelect={(id) => setParam('tab', id)}
          idPrefix="cert-tracker"
          label={navItemById('cert-tracker').label}
        >
          <div className="space-y-4">
            {tracker.error && <Alert>{tracker.error}</Alert>}
            {tracker.conflict && (
              <Alert tone="conflict">
                <span>
                  {tracker.conflict} Your changes are still in the form; copy anything you want to
                  keep before reloading.
                </span>
                <Button size="sm" variant="outline" onClick={reloadLatest}>
                  Reload latest
                </Button>
              </Alert>
            )}
            {!tracker.complete && (
              <Alert tone="conflict">
                Only the first records could be read; the lists may be missing some.
              </Alert>
            )}
            <div className="grid gap-4 lg:grid-cols-[minmax(18rem,24rem)_1fr]">
              <TabList
                tab={activeTab}
                tracker={tracker}
                selectedId={tracker.current?.id ?? null}
                onSelect={select}
              />
              <div className="min-w-0">
                <Pane
                  mode={mode}
                  form={form}
                  setForm={setForm}
                  tracker={tracker}
                  today={today}
                  onSubmit={submit}
                  onCancel={() => guard(endForm)}
                  onEdit={startEdit}
                  onDelete={() => setAsking('delete')}
                />
              </div>
            </div>
          </div>
        </HubTabs>
      )}
      <ConfirmModal
        open={asking === 'delete'}
        title="Delete this record?"
        description="The record, its vouchers, sparks and change log are removed from the tracker. The Certifications page and any draft are not touched. This cannot be undone from this page."
        confirmLabel="Delete"
        destructive
        onConfirm={answer}
        onCancel={() => setAsking(null)}
      />
      <ConfirmModal
        open={Boolean(asking && asking !== 'delete')}
        title="Discard what you typed?"
        description="The form has changes that are not saved. Leave it and lose them?"
        confirmLabel="Discard"
        onConfirm={answer}
        onCancel={() => setAsking(null)}
      />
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
