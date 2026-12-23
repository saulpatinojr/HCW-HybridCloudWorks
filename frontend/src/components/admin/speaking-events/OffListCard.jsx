/**
 * Speaking → Settings, "Off your list" (owner request 2026-12-23): the
 * Declined and Not going events whose days are over (closedEvents.js). Until
 * then they were a choice under Show on Future Events. Each can be put back,
 * or deleted for good with the trash button, which asks first.
 *
 * TWO KINDS OF ROW, each deleted its own way. An event the owner added is
 * deleted through the hub's editor, whose question the page draws. For a
 * directory event only what the owner saved about it is ours to delete; if
 * its call is still open the directory goes on listing it, and the question
 * says so.
 *
 * The rows are worked out from the hub's stored events and the tab's one
 * directory read (useApplyEvents, ADR 0045). An owner's event counts here
 * whatever its date, because Upcoming and Past leave it out as well. A stored
 * row with a Sessionize id is a Sessionize talk, never listed here.
 *
 * NOTHING IS LISTED UNTIL EVERYTHING IT RESTS ON IS READ. Without the days
 * setting an event the owner keeps would be here; without the stored events a
 * merged one's directory copy would; without Sessionize an old talk of its
 * would pass for the owner's own. Each would have a trash button beside it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { useAuthReady } from '@/hooks/useAuthReady';
import { storedSessionizeId } from '@/lib/speakingEvents';
import {
  applyStatusInfo,
  eventRange,
  formatDay,
  formatRange,
  noteForm,
  notePayload,
  ownStatus,
  todayDay,
} from './applyModel';
import { hasLeft, leavesOn, savedAsRow } from './closedEvents';
import { manualRow, withoutMerged } from './manualOpportunities';
import { Dismissible, EditorNotices, ReadsStatus, allLanded } from './TabParts';
import useApplyEvents from './useApplyEvents';
import useManualStatus from './useManualStatus';

/** Every row the rule has taken off, the last to go first. */
export function offListRows({ manualEntries, stored, directory, today, daysKept }) {
  const own = (manualEntries ?? [])
    .filter((entry) => storedSessionizeId(entry) === null)
    .map(manualRow);
  const { events, saved } = withoutMerged(directory, stored);
  return [...own, ...events, ...saved.map(savedAsRow)]
    .filter((row) => hasLeft(row, today, daysKept))
    .sort((a, b) => leavesOn(b, daysKept).localeCompare(leavesOn(a, daysKept)));
}

const STILL_LISTED =
  ' Community Days still lists this event, so it goes back to Future Events with no status.';
const MAYBE_LISTED =
  ' If Community Days still lists this event, it goes back to Future Events with no status.';

/** Whether deleting brings the event back: known only from a list that was read. */
function listedText(row, listStatus) {
  if (!row.saved) return STILL_LISTED;
  return listStatus === 'ok' ? '' : MAYBE_LISTED;
}

const deleteQuestion = (row, listStatus) =>
  `“${row.title}”. Its status, costs, notes and estimate are deleted, which cannot be undone.${listedText(row, listStatus)}`;

/** One of the owner's own whose day has passed: Future Events would not list it again. */
const isPast = (row, today) => Boolean(row.manual && row.endDate) && row.endDate < today;

/** How many rows are drawn before "Show all". */
const FIRST_ROWS = 10;

function OffListRow({ row, daysKept, busy, error, onPutBack, onDelete }) {
  return (
    <li className="space-y-1 rounded-md border border-border p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="mb-0 break-words text-sm font-medium">{row.title}</p>
          <p className="mb-0 text-muted-foreground">
            {formatRange(eventRange(row))} · Taken off {formatDay(leavesOn(row, daysKept))}
          </p>
        </div>
        <StatusBadge status={applyStatusInfo(ownStatus(row))} />
      </div>
      <div className="flex flex-wrap gap-2">
        {onPutBack && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={busy}
            onClick={onPutBack}
            aria-label={`Put ${row.title} back on your list`}
          >
            <Undo2 className="mr-1 h-3 w-3" /> Put back
          </Button>
        )}
        {onDelete && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-destructive hover:text-destructive"
            disabled={busy}
            onClick={onDelete}
            title="Delete for good"
            aria-label={`Delete ${row.title} for good`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mb-0 text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}

/** The two writes, each sent the way its kind of row is stored. */
function useOffListActions({ apply, stored, editor, askDelete }) {
  const statuses = useManualStatus(stored);
  const { busyIds } = apply;
  const [done, setDone] = useState('');
  const say = (landed, text) => landed && setDone(text);
  return {
    done: statuses.done?.text ?? done,
    errorOf: (row) => statuses.errors[row.id],
    isBusy: (row) =>
      row.manual
        ? statuses.pending[row.id] !== undefined || editor?.deleting === row.docId
        : busyIds.has(row.id),
    putBack: (row) =>
      row.manual
        ? statuses.change(row, 'idea')
        : apply
            .save(
              row.id,
              notePayload({ ...noteForm(row.note), status: '' }).payload,
              row.note.etag ?? ''
            )
            .then((landed) => say(landed, `${row.title} is back on Future Events.`)),
    clear: (row) =>
      apply
        .clear(row.id, row.note.etag)
        .then((landed) => say(landed, `What you saved for ${row.title} is deleted.`)),
    remove: (row) => {
      if (!row.manual) return () => askDelete(row);
      return editor ? () => editor.requestRemove(row.docId) : null;
    },
  };
}

const NO_ROWS = Object.freeze([]);

export default function OffListCard({ data, editor = null, settings }) {
  const { authReady } = useAuthReady();
  const apply = useApplyEvents(authReady);
  const { read } = apply;
  const { daysKept } = settings.values;
  const [asking, setAsking] = useState(null);
  const [all, setAll] = useState(false);
  const actions = useOffListActions({ apply, stored: data.stored, editor, askDelete: setAsking });
  const today = todayDay();
  const reads = [settings.read, read, data.stored, data.sessionize];
  const settled = allLanded(reads);
  const rows = useMemo(
    () =>
      settled
        ? offListRows({
            manualEntries: data.rows?.manualEntries,
            stored: data.stored.data,
            directory: read.data,
            today,
            daysKept,
          })
        : NO_ROWS,
    [settled, data.rows, data.stored.data, read.data, today, daysKept]
  );

  // The row pressed is gone after a delete, and focus would be lost with it.
  const list = useRef(null);
  const count = useRef(rows.length);
  useEffect(() => {
    if (rows.length < count.current && document.activeElement === document.body)
      list.current?.focus({ preventScroll: true });
    count.current = rows.length;
  }, [rows.length]);

  const confirmDelete = () => {
    const row = asking;
    setAsking(null);
    if (row?.note?.etag) actions.clear(row);
  };

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <SectionHeading title="Off your list" aside={settled ? ` (${rows.length})` : ''}>
          Events you marked Declined or Not going, after the time you chose under “Keep declined
          events for”. They stay here until you put one back, which clears its Declined or Not going
          status, or delete it.
        </SectionHeading>
        {editor && <EditorNotices editor={editor} />}
        {apply.writeError && (
          <Dismissible onDismiss={apply.clearWriteError}>{apply.writeError}</Dismissible>
        )}
        <ReadsStatus reads={reads} label="the events off your list" />
        <p role="status" className="sr-only">
          {actions.done}
        </p>
        <div
          ref={list}
          role="group"
          aria-label="Off your list"
          tabIndex={-1}
          className="space-y-2 outline-none"
        >
          {rows.length > 0 && (
            <ul className="space-y-2" aria-label="Events off your list">
              {(all ? rows : rows.slice(0, FIRST_ROWS)).map((row) => (
                <OffListRow
                  key={row.id}
                  row={row}
                  daysKept={daysKept}
                  busy={actions.isBusy(row)}
                  error={actions.errorOf(row)}
                  onPutBack={isPast(row, today) ? null : () => actions.putBack(row)}
                  onDelete={actions.remove(row)}
                />
              ))}
            </ul>
          )}
          {rows.length > FIRST_ROWS && !all && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setAll(true)}
            >
              Show all {rows.length}
            </Button>
          )}
          {rows.length === 0 && settled && (
            <EmptyState
              compact
              title="Nothing is off your list."
              description={
                daysKept === 0
                  ? 'Declined and Not going events are kept on Future Events for good.'
                  : `Declined and Not going events come here after ${daysKept} days.`
              }
            />
          )}
        </div>
      </CardContent>
      <ConfirmModal
        open={Boolean(asking)}
        title="Delete what you saved for this event?"
        description={asking ? deleteQuestion(asking, read.data.status) : ''}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setAsking(null)}
      />
    </Card>
  );
}
