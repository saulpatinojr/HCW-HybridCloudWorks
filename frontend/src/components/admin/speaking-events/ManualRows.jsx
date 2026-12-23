/**
 * The owner's own speaking events on the Future Events tab (owner request
 * 2026-11-25): the row for one entry, its Edit button, "Add an event", and
 * the hub's form when it is open on this tab. Which entries are listed is
 * decided in manualOpportunities.js; this file only draws them.
 *
 * The status can be changed on the row at any time, whatever it is now
 * (useManualStatus.js), and Edit opens the entry's form in the row itself:
 * drawn at the top of the tab, it opened out of sight of a row further down.
 *
 * Edit opens the stored entry's own form (the hub's shared editor,
 * useEventEditor), never this tab's status and costs: those are stored per
 * directory event. Without an editor (the tab drawn on its own) Edit is a
 * link to the entry's form on the hub.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ORIGIN_RECORD_PATHS } from '@/lib/pageLinks';
import TechnologyChips from '@/components/admin/shared/TechnologyChips';
import EventForm from './EventForm';
import { EditorNotices } from './TabParts';
import { CLOSE_TONES, Overlap, RowHeader } from './ApplyRowParts';
import { SPEAKING_STATUSES, speakingStatusInfo } from './eventModel';
import { callCloseInfo, eventRange, formatRange, locationLine } from './applyModel';

/** Where Edit on a manual row links when the tab has no editor: the entry's form on the hub. */
export const manualEditHref = (row) => ORIGIN_RECORD_PATHS.speaking({ id: row.docId });
/** The badge on the owner's own rows, beside the entry's own status. */
export const MANUAL_BADGE = {
  id: 'manual',
  label: 'Added by you',
  tone: 'muted',
  help: 'A speaking event you entered yourself on the Speaking page.',
};
export const MANUAL_NO_ESTIMATE =
  'Not available for an event you added yourself: the estimate reads the directory’s copy of an event.';

/** Whether the hub's form is open on this row's entry. */
export const isEditing = (editor, row) =>
  Boolean(row.manual && editor?.isOpen && editor.editingId === row.docId);

/** Edit on a manual row: the hub's own form for the entry, or a link to it. */
function ManualEdit({ event, onEdit, busy, buttonRef }) {
  const label = `Edit ${event.title}`;
  if (onEdit) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-xs"
        onClick={onEdit}
        // A form opened now would hold the status from before the change on its way.
        disabled={busy}
        ref={buttonRef}
        aria-label={label}
      >
        <Pencil className="mr-1 h-3 w-3" /> Edit event
      </Button>
    );
  }
  return (
    <Button asChild size="sm" variant="outline" className="h-7 text-xs">
      <Link to={manualEditHref(event)} aria-label={label}>
        <Pencil className="mr-1 h-3 w-3" /> Edit event
      </Link>
    </Button>
  );
}

/** The id of a row's status pull-down, so focus can follow a row that moved. */
export const statusFieldId = (rowId) => `status-${rowId}`;

/**
 * The row's status pull-down; every status is always on offer. A choice made
 * with the mouse or a finger saves at once. With the keyboard the arrow keys
 * step through the choices, and each step counts as a change, so there the
 * choice waits for Save.
 */
function ManualStatus({ event, statuses }) {
  const id = statusFieldId(event.id);
  const byKeyboard = useRef(false);
  const [choice, setChoice] = useState(null);
  const save = (status) => {
    setChoice(null);
    statuses.change(event, status);
  };
  const sending = statuses.pending[event.id];
  const error = statuses.errors[event.id];
  return (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-xs text-muted-foreground">
          Your status
        </label>
        <select
          id={id}
          aria-label={`Your status for ${event.title}`}
          className="block h-7 w-32 rounded-md border border-input bg-background px-2 text-xs"
          value={sending ?? choice ?? event.talkStatus}
          disabled={sending !== undefined}
          onKeyDown={() => {
            byKeyboard.current = true;
          }}
          onPointerDown={() => {
            byKeyboard.current = false;
          }}
          onChange={(e) => (byKeyboard.current ? setChoice(e.target.value) : save(e.target.value))}
        >
          {SPEAKING_STATUSES.map((status) => (
            <option key={status} value={status}>
              {speakingStatusInfo(status).label}
            </option>
          ))}
        </select>
        {choice !== null && choice !== event.talkStatus && sending === undefined && (
          <Button
            size="sm"
            className="h-7 text-xs"
            onClick={() => save(choice)}
            aria-label={`Save the status of ${event.title}`}
          >
            Save
          </Button>
        )}
        {sending !== undefined && (
          <Loader2 className="h-3 w-3 animate-spin" aria-label="Saving the status" />
        )}
      </div>
      {error && (
        <p role="alert" className="mb-0 mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * A speaking event the owner added by hand. The same dates,
 * days left and clash words as a directory row; its notes and its form are
 * the stored entry's own, so Edit opens that entry rather than this tab's
 * status and costs (those belong to directory events).
 */
export function ManualRow({ event, overlap, today, onEdit, statuses, editor, children }) {
  const close = callCloseInfo(event.callCloses, today);
  const open = isEditing(editor, event);
  const formRef = useRef(null);
  const editRef = useRef(null);
  const wasOpen = useRef(open);
  // The button pressed is gone once the form opens (and the reverse), so focus is moved by hand.
  useEffect(() => {
    if (open !== wasOpen.current) (open ? formRef : editRef).current?.focus();
    wasOpen.current = open;
  }, [open]);
  return (
    <li className="space-y-2 rounded-xl border border-border p-4" data-event={event.id}>
      <RowHeader event={event} badge={speakingStatusInfo(event.talkStatus)} origin={MANUAL_BADGE} />
      {/* The talk’s technologies, under its name as in the hub’s tables (#1967); the row’s own spacing sets the gap. */}
      <TechnologyChips values={event.technologies} className="" />
      <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">Where</dt>
        <dd>{locationLine(event)}</dd>
        <dt className="text-muted-foreground">When</dt>
        <dd>{formatRange(eventRange(event))}</dd>
        <dt className="text-muted-foreground">Call for speakers</dt>
        <dd className={CLOSE_TONES[close.tone]}>{close.label}</dd>
        {event.entryNotes && (
          <>
            <dt className="text-muted-foreground">Your notes</dt>
            <dd className="whitespace-pre-wrap break-words">{event.entryNotes}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Estimate</dt>
        <dd className="text-muted-foreground">{MANUAL_NO_ESTIMATE}</dd>
      </dl>
      <Overlap overlap={overlap} />
      {children}
      {open ? (
        <div ref={formRef} tabIndex={-1} className="space-y-2 outline-none">
          <EditorNotices editor={editor} />
          <EventForm editor={editor} />
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          {statuses && <ManualStatus event={event} statuses={statuses} />}
          <ManualEdit
            event={event}
            onEdit={onEdit}
            busy={statuses?.pending[event.id] !== undefined}
            buttonRef={editRef}
          />
        </div>
      )}
    </li>
  );
}

/**
 * What Edit on a manual row does with the hub's editor: open the stored
 * entry's own form. Null without an editor, so the row links to the hub
 * instead. An entry that has gone from the hub's copy (deleted on another
 * tab a moment ago) opens nothing rather than an empty form.
 */
export function manualEditAction(editor, manualEntries) {
  if (!editor) return () => null;
  return (row) => {
    const entry = (manualEntries ?? []).find((stored) => stored._docId === row.docId);
    return entry ? () => editor.openEditManual(entry) : null;
  };
}

/** "Add an event", beside Refresh: the hub's form for a new entry with the status Idea. */
export function AddEventButton({ editor }) {
  if (!editor) return null;
  return (
    <Button
      size="sm"
      onClick={editor.openNewIdea}
      title="An event you found yourself: saved on the Speaking page with the status Idea"
    >
      <Plus className="mr-1 h-4 w-4" /> Add an event
    </Button>
  );
}

/**
 * The hub's form at the top of the tab: for a new event, or for one opened
 * elsewhere that no row here is showing. `inRow` is true when a row draws it.
 */
export function ManualEditor({ editor, inRow }) {
  if (!editor || inRow) return null;
  return (
    <>
      <EditorNotices editor={editor} />
      {editor.isOpen && <EventForm editor={editor} />}
    </>
  );
}
