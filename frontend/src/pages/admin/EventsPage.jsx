/**
 * /admin/events — Events (#2228): events the owner wants to ATTEND, with
 * their dates, place, links, key dates, trip, costs and who pays. The
 * Speaking page tracks talks the owner gives; this page tracks going.
 *
 * PRIVATE AND OWNER ONLY. Every route asks for the owner's role
 * (super_admin); nothing here is published, and nothing here registers,
 * books or pays for anything. Events, their trip items and their deadlines
 * also show on the admin Calendar, labelled Attending, beside talks
 * (labelled Speaking), for the owner only.
 *
 * `?event=<id>` opens one event (the Calendar links here that way).
 */
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Lock, Plus, RefreshCw, Server, ShieldAlert } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { useAuthReady } from '@/hooks/useAuthReady';
import EventForm from './events/EventForm';
import EventView from './events/EventView';
import {
  EVENTS_MIN_ROLE,
  EVENT_PARAM,
  PRIVATE_BANNER,
  STATUS_LABELS,
  emptyForm,
  formatDays,
  formFromEvent,
  isDirty,
  payloadFromForm,
} from './events/eventsModel';
import { useEvents } from './events/useEvents';

const HELP = [
  'Keep track of events you want to go to: when and where, the links, the deadlines, what it will cost and who pays.',
  'Add the trip under each event: flights, hotel nights, dinners and tours.',
  'Each event, its trip and its deadlines show on the Calendar, labelled Attending, next to your talks (labelled Speaking), so clashes are easy to spot.',
  'This page only keeps notes. It never registers, books or pays for anything.',
];

/** The workflow that deploys the server code (the Azure Functions app). */
const SERVER_DEPLOY_URL =
  'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml';

function ServerNotUpdated({ onRetry }) {
  return (
    <EmptyState
      icon={Server}
      title="The server has not been updated for Events yet"
      onRetry={onRetry}
      description={
        <>
          This page is live, but the server it talks to is an older version without it, so nothing
          can be read or saved here yet. It works once the server deploy has run: in{' '}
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

function EventList({ events, selectedId, onSelect, loading }) {
  if (loading && events.length === 0)
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (events.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No events yet. Press New event to add one.</p>
    );
  }
  return (
    <ul className="space-y-1" aria-label="Events">
      {events.map((event) => (
        <li key={event.id}>
          <button
            type="button"
            onClick={() => onSelect(event.id)}
            aria-current={event.id === selectedId ? 'true' : undefined}
            className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
              event.id === selectedId ? 'border-primary bg-muted' : 'border-border hover:bg-muted'
            }`}
          >
            <span className="block font-medium text-foreground">{event.name}</span>
            <span className="block text-xs text-muted-foreground">
              {[formatDays(event.startDate, event.endDate), event.city, STATUS_LABELS[event.status]]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Pane({ mode, form, setForm, data, current, onSubmit, onCancel, onEdit, onDelete }) {
  if (mode && form) {
    return (
      <EventForm
        mode={mode}
        form={form}
        onChange={setForm}
        onSubmit={onSubmit}
        onCancel={onCancel}
        busy={data.busy}
      />
    );
  }
  if (current) {
    return (
      <EventView
        event={current}
        events={data.events}
        data={data}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    );
  }
  return (
    <p className="text-sm text-muted-foreground">Choose an event to see it, or press New event.</p>
  );
}

function useSelection(events) {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get(EVENT_PARAM);
  const select = (id) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set(EVENT_PARAM, id);
        else next.delete(EVENT_PARAM);
        return next;
      },
      { replace: true }
    );
  const current = useMemo(
    () => events.find((event) => event.id === selectedId) ?? null,
    [events, selectedId]
  );
  return { selectedId, current, select };
}

function EventsDesk() {
  const { authReady } = useAuthReady();
  const data = useEvents({ authReady });
  const { current, select } = useSelection(data.events);
  const [mode, setMode] = useState(null); // null | 'new' | 'edit'
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  // The event an edit form was opened on, with its version stamp then: a save
  // goes to that event under that stamp, whatever was reloaded since, so
  // another tab's change is refused (409), never silently overwritten.
  const [target, setTarget] = useState(null);
  const [asking, setAsking] = useState(null); // null | { remove: event } | { next }
  // An event that disappears (deleted elsewhere), or a different event opened
  // by link, ends its edit form: hidden, and nothing to discard.
  const editingGone = mode === 'edit' && (!current || current.id !== target?.id);
  const shownMode = editingGone ? null : mode;
  const dirty = !editingGone && Boolean(form) && isDirty(form, original);

  const endForm = () => {
    setMode(null);
    setForm(null);
    setOriginal(null);
    setTarget(null);
  };
  const guard = (next) => (dirty ? setAsking({ next }) : next());
  const open = (nextMode, filled, event = null) => {
    data.clearMessages();
    setTarget(event ? { id: event.id, etag: event.etag } : null);
    setMode(nextMode);
    setForm(filled);
    setOriginal(filled);
  };

  const submit = async () => {
    const fields = payloadFromForm(form);
    const saved = mode === 'new' ? await data.create(fields) : await data.update(target, fields);
    if (saved) {
      endForm();
      select(saved.id);
    }
  };

  const answer = async () => {
    const asked = asking;
    setAsking(null);
    if (asked?.remove) {
      if (await data.remove(asked.remove)) select(null);
    } else {
      endForm();
      asked?.next?.();
    }
  };

  const reloadLatest = () => {
    data.clearMessages();
    endForm();
    data.reload();
  };

  return (
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="gap-1"
              disabled={data.serverMissing}
              onClick={() => guard(() => open('new', emptyForm()))}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New event
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-1"
              onClick={data.reload}
              disabled={data.loading}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
            </Button>
          </div>
        }
      />
      <PrivateBanner />
      {data.serverMissing ? (
        <ServerNotUpdated onRetry={data.reload} />
      ) : (
        <>
          {data.error && <Alert>{data.error}</Alert>}
          {data.conflict && (
            <Alert tone="conflict">
              <span>
                {data.conflict} What you typed is still in the form; copy anything you want to keep
                before reloading.
              </span>
              <Button size="sm" variant="outline" onClick={reloadLatest}>
                Reload latest
              </Button>
            </Alert>
          )}
          <div className="grid gap-4 lg:grid-cols-[minmax(16rem,20rem)_1fr]">
            <EventList
              events={data.events}
              selectedId={current?.id ?? null}
              onSelect={(id) =>
                guard(() => {
                  endForm();
                  data.clearMessages();
                  select(id);
                })
              }
              loading={data.loading}
            />
            <div className="min-w-0">
              <Pane
                mode={shownMode}
                form={form}
                setForm={setForm}
                data={data}
                current={current}
                onSubmit={submit}
                onCancel={() => guard(endForm)}
                onEdit={() => open('edit', formFromEvent(current), current)}
                onDelete={() => setAsking({ remove: current })}
              />
            </div>
          </div>
        </>
      )}
      <ConfirmModal
        open={Boolean(asking?.remove)}
        title="Delete this event?"
        description="The event, its trip items and its costs are removed, and it leaves the Calendar. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={answer}
        onCancel={() => setAsking(null)}
      />
      <ConfirmModal
        open={Boolean(asking?.next)}
        title="Discard what you typed?"
        description="The form has changes that are not saved. Leave it and lose them?"
        confirmLabel="Discard"
        onConfirm={answer}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}

export default function EventsPage() {
  const role = useAdminRole();
  // A missing role (no provider above, as in a test) says nothing; the API still answers for itself.
  const allowed = role === null || satisfiesRole(role, EVENTS_MIN_ROLE);
  if (allowed) return <EventsDesk />;
  return (
    <div className="space-y-6">
      <SharedPageHeader help={HELP} />
      <PrivateBanner />
      <EmptyState
        icon={ShieldAlert}
        title="Events is the owner's alone"
        description="Ask the owner if you need access."
      />
    </div>
  );
}
