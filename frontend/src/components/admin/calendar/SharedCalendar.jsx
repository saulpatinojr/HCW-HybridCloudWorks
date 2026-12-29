/**
 * The one calendar (ADR 0033 §2: "Calendar aggregates newsletter sends; the
 * hub keeps its month view as a filtered embed"). The Calendar page renders
 * it over every kind; the Newsletter hub renders it with `kinds=['newsletter']`
 * and its own `onSelectItem`, so both read the same items the same way.
 *
 * It owns the view, the cursor and the filters, reads through
 * `useCalendarItems`, writes through `useCalendarWrites`, and REFETCHES after
 * every mutation — the top bug of the page it replaces was never doing so.
 * The preview dialog's actions report back through `onDone`, which is that
 * refetch.
 */
import React, { useMemo, useState } from 'react';
import EmptyState from '@/components/admin/shared/EmptyState';
import { AlertTriangle, Loader2 } from 'lucide-react';
import CalendarToolbar, { ShapeKey } from './CalendarToolbar';
import { AgendaView, ItemLine, MonthGrid, WeekView } from './CalendarViews';
import ItemPreviewDialog, { ItemPanel } from './ItemPreviewDialog';
import ScheduleDialog from './ScheduleDialog';
import useCalendarItems from './useCalendarItems';
import useCalendarWrites from './useCalendarWrites';
import { useNoSide } from './useNarrow';
import { shapeOf } from '@/lib/calendarLook';
import {
  KINDS,
  applyFilters,
  browserTimeZone,
  channelsOf,
  findConflicts,
  groupByDay,
  stepCursor,
  whenWords,
} from './calendarModel';

export { planDrop } from './useCalendarWrites';

const EMPTY_FILTERS = Object.freeze({ hidden: [], kinds: [], status: '', channel: '' });

/** The grid for the view, or the empty states the agenda needs. */
function CalendarBody({ view, read, visible, viewProps, onMore }) {
  if (view === 'month') return <MonthGrid {...viewProps} onMore={onMore} />;
  if (view === 'week') return <WeekView {...viewProps} />;
  if (visible.length > 0) return <AgendaView {...viewProps} />;
  const filtered = read.items.length > 0;
  return (
    <EmptyState
      variant={filtered ? 'filtered' : 'empty'}
      title={filtered ? 'Nothing matches these filters' : 'Nothing in the next thirty days'}
      description={
        filtered
          ? 'Clear a filter to see the rest.'
          : 'Add a date, or schedule content that is waiting for one.'
      }
    />
  );
}

/** Loading, error, or the body with its "everything filtered" footnote. */
function CalendarContent({ read, view, visible, viewProps, onMore }) {
  if (read.error) {
    return (
      <EmptyState
        variant="error"
        title="The calendar could not be read"
        description={read.error}
        onRetry={read.refresh}
      />
    );
  }
  if (read.loading) {
    return (
      <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the calendar…
      </p>
    );
  }
  const allHidden = view !== 'agenda' && read.items.length > 0 && visible.length === 0;
  return (
    <div aria-busy={read.pending}>
      <CalendarBody
        view={view}
        read={read}
        visible={visible}
        viewProps={viewProps}
        onMore={onMore}
      />
      {allHidden && (
        <p className="pt-2 text-sm text-muted-foreground">
          Every item is hidden by the filters above.
        </p>
      )}
    </div>
  );
}

/**
 * The schedule dialog to show, if any: the write hook's own request first,
 * else a Schedule… press on the Waiting for a date tab arriving as a prop.
 */
function activeDialog(scheduling, scheduleRequest, now) {
  if (scheduling) return scheduling;
  if (!scheduleRequest) return null;
  return { content: scheduleRequest.content, day: scheduleRequest.day || now, mode: 'schedule' };
}

/** Names the sources whose items are missing from this read. */
function SourceWarning({ warnings }) {
  if (warnings.length === 0) return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-md border border-warn-border bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Some sources could not be read, so their items are missing: {warnings.join('; ')}</span>
    </p>
  );
}

/** Said when the server still answers in its shape from before #2162. */
export const OLDER_SERVER_NOTE =
  'The server has not been updated for talks yet, so a talk over several days shows on its first day only. This fixes itself after the next server deploy.';

function OlderServerNote({ items }) {
  if (!items.some((item) => item.meta?.olderServer)) return null;
  return (
    <p role="status" className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
      {OLDER_SERVER_NOTE}
    </p>
  );
}

/** The ScheduleDialog keyed on its content and day, so a new request starts a fresh form. */
function CalendarScheduleDialog({ dialog, unscheduled, items, busy, onSubmit, onClose }) {
  return (
    <ScheduleDialog
      open
      key={`${dialog.content?.id ?? 'pick'}:${dialog.day?.getTime?.() ?? ''}`}
      content={dialog.content}
      choices={unscheduled}
      initialDay={dialog.day}
      initialTime={dialog.time || '09:00'}
      items={items}
      excludeId={dialog.excludeId || null}
      mode={dialog.mode}
      busy={busy}
      onSubmit={onSubmit}
      onClose={onClose}
    />
  );
}

/** The next things that need the owner, beside the calendar while nothing is open. */
const COMING_UP = 5;
function ComingUp({ enabled, now, refreshToken, onSelect }) {
  const read = useCalendarItems({ view: 'soon', cursor: now, enabled, refreshToken });
  const next = read.items
    .filter((item) => shapeOf(item) !== 'quiet' && item.status !== 'done')
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
    .slice(0, COMING_UP);
  if (read.error || read.loading) return null;
  return (
    <section aria-label="Coming up" className="rounded-xl border bg-card p-6">
      <h2 className="type-card-title m-0">Coming up</h2>
      {next.length === 0 ? (
        <p className="m-0 mt-3 text-muted-foreground">Nothing in the next sixty days.</p>
      ) : (
        <div className="-mx-2 mt-3">
          {next.map((item) => (
            <ItemLine key={item.id} item={item} day={whenWords(item).day} onSelect={onSelect} />
          ))}
        </div>
      )}
    </section>
  );
}

/** What stands beside the calendar: the opened item, else what is coming up. */
function Beside({ opened, ...rest }) {
  return (
    <div className="min-w-0">{opened ? <ItemPanel {...opened} /> : <ComingUp {...rest} />}</div>
  );
}

/** The items as the grid needs them: what the filters keep, by day, and what collides. */
function useArranged(items, filters) {
  const visible = useMemo(() => applyFilters(items, filters), [items, filters]);
  const days = useMemo(() => groupByDay(visible), [visible]);
  const conflicts = useMemo(() => findConflicts(items), [items]);
  const channels = useMemo(() => channelsOf(items), [items]);
  return { visible, days, conflicts, channels };
}

/**
 * The opened item: which one, whether it stands beside the calendar or in a
 * dialog, and what both are given. `onSelectItem` replaces all of it.
 */
function useOpenedItem({ beside, items, onDone, onReschedule, onSelectItem }) {
  const [item, setItem] = useState(null);
  const roomBeside = !useNoSide() && beside;
  const close = () => setItem(null);
  return {
    select: onSelectItem || setItem,
    inPanel: roomBeside && Boolean(item),
    selectedId: roomBeside ? (item?.id ?? null) : undefined,
    opened: {
      item,
      items,
      onClose: close,
      onDone: () => {
        close();
        onDone();
      },
      onReschedule: (moving) => {
        close();
        onReschedule(moving);
      },
    },
  };
}

/**
 * @param {object} props
 * @param {string[]|null} [props.kinds] server-side narrowing; null is every kind
 * @param {'month'|'week'|'agenda'} [props.initialView]
 * @param {Date} [props.initialCursor]
 * @param {(item: object) => void} [props.onSelectItem] replaces the preview dialog
 * @param {object[]} [props.unscheduled] content waiting for a date, for the dialog's picker
 * @param {() => void} [props.onChanged] told after every write, so a sibling panel can refetch too
 * @param {boolean} [props.enabled]
 * @param {number} [props.refreshToken] changes when something outside the grid changed what it shows
 * @param {object|null} [props.scheduleRequest] `{ content, day? }` from outside (the panel's Schedule…); cleared via onScheduleHandled
 * @param {() => void} [props.onScheduleHandled]
 * @param {boolean} [props.beside] keep Coming up, and the opened item where there is room, beside the calendar
 * @param {Date} [props.today] injected for tests
 */
export default function SharedCalendar({
  kinds = null,
  initialView = 'month',
  initialCursor,
  onSelectItem,
  unscheduled = [],
  onChanged,
  enabled = true,
  refreshToken = 0,
  scheduleRequest = null,
  onScheduleHandled,
  beside = false,
  today,
}) {
  // One clock for as long as the calendar is open: a new Date on every draw would read again on every draw.
  const [openedAt] = useState(() => new Date());
  const now = today || openedAt;
  const [view, setView] = useState(initialView);
  const [cursor, setCursor] = useState(initialCursor || now);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const read = useCalendarItems({ view, cursor, kinds, enabled, refreshToken });
  // Every write ends here: the refetch, and the word to a sibling panel.
  const [writeCount, setWriteCount] = useState(0);
  const changed = () => {
    read.refresh();
    setWriteCount((count) => count + 1);
    onChanged?.();
  };
  const writes = useCalendarWrites({ onChanged: changed });
  const { visible, days, conflicts, channels } = useArranged(read.items, filters);

  const dialog = activeDialog(writes.scheduling, scheduleRequest, now);
  const closeDialog = () => {
    writes.setScheduling(null);
    onScheduleHandled?.();
  };

  const { opened, inPanel, selectedId, select } = useOpenedItem({
    beside,
    items: read.items,
    onDone: changed,
    onReschedule: writes.reschedule,
    onSelectItem,
  });
  const showWeekOf = (day) => {
    setCursor(day);
    setView('week');
  };

  const viewProps = {
    cursor,
    days,
    conflicts,
    today: now,
    onSelect: select,
    onAdd: writes.quickCreate,
    onDrop: writes.onDrop,
    selectedId,
  };

  return (
    <div className="space-y-6">
      <CalendarToolbar
        view={view}
        cursor={cursor}
        filters={filters}
        channels={channels}
        kinds={kinds || KINDS}
        showKindFilter={!kinds || kinds.length > 1}
        pending={read.pending}
        onView={setView}
        onStep={(delta) => setCursor((current) => stepCursor(view, current, delta))}
        onToday={() => setCursor(now)}
        onFilters={setFilters}
        onRefresh={read.refresh}
      />

      <SourceWarning warnings={read.warnings} />
      <OlderServerNote items={read.items} />

      <div className={beside ? 'cal-with-side' : undefined}>
        <div className="min-w-0 space-y-4">
          <CalendarContent
            read={read}
            view={view}
            visible={visible}
            viewProps={viewProps}
            onMore={showWeekOf}
          />
          <ShapeKey timeZone={browserTimeZone()} />
        </div>
        {beside && (
          <Beside
            opened={inPanel ? opened : null}
            enabled={enabled}
            now={now}
            refreshToken={`${refreshToken}:${writeCount}`}
            onSelect={select}
          />
        )}
      </div>

      {!onSelectItem && !inPanel && <ItemPreviewDialog {...opened} />}

      {dialog && (
        <CalendarScheduleDialog
          dialog={dialog}
          unscheduled={unscheduled}
          items={read.items}
          busy={writes.busy}
          onSubmit={async (picked) => {
            if (await writes.submitSchedule(picked)) closeDialog();
          }}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
