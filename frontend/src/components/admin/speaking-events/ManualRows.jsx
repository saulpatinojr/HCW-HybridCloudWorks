/**
 * The owner's own speaking events on the Future Events tab (owner request
 * 2026-11-25): the row for one entry, its Edit button, "Add an event", and
 * the hub's form when it is open on this tab. Which entries are listed is
 * decided in manualOpportunities.js; this file only draws them.
 *
 * Edit opens the stored entry's own form (the hub's shared editor,
 * useEventEditor), never this tab's status and costs: those are stored per
 * directory event. Without an editor (the tab drawn on its own) Edit is a
 * link to the entry's form on the hub.
 */
import React from 'react';
import { Link } from 'react-router';
import { Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ORIGIN_RECORD_PATHS } from '@/lib/pageLinks';
import TechnologyChips from '@/components/admin/shared/TechnologyChips';
import EventForm from './EventForm';
import { EditorNotices } from './TabParts';
import { CLOSE_TONES, Overlap, RowHeader } from './ApplyRowParts';
import { httpUrl } from './eventModel';
import {
  NO_COSTS,
  attendanceCost,
  callCloseInfo,
  costsLine,
  eventRange,
  formatRange,
  locationLine,
} from './applyModel';

/** Where Edit on a manual row links when the tab has no editor: the entry's form on the hub. */
export const manualEditHref = (row) => ORIGIN_RECORD_PATHS.speaking({ id: row.docId });
/** The badge on the owner's own rows, in place of the tab's status. */
export const MANUAL_BADGE = {
  id: 'manual',
  label: 'Added by you',
  tone: 'muted',
  help: 'A speaking event you entered on the Speaking page, with the status Idea.',
};
export const MANUAL_NO_ESTIMATE =
  'Not available for an event you added yourself: the estimate reads the directory’s copy of an event.';

/** Edit on a manual row: the hub's own form for the entry, or a link to it. */
function ManualEdit({ event, onEdit }) {
  const label = `Edit ${event.title}`;
  if (onEdit) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-xs"
        onClick={onEdit}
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

/**
 * The directory event an entry was merged with: its page, its link to apply,
 * what it costs to attend, the costs and notes saved for it, and the way back. When
 * the directory no longer lists it, only its name and page are known.
 */
function MergedWith({ merged: { ref, event }, title, busy, onSeparate }) {
  const page = httpUrl(ref.url);
  const callUrl = httpUrl(event?.callUrl);
  const costs = costsLine(event?.note);
  return (
    <>
      <dt className="text-muted-foreground">Merged with</dt>
      <dd className="break-words">
        {page ? (
          <a href={page} target="_blank" rel="noopener noreferrer" className="underline">
            {ref.title || 'Community Days event'}
          </a>
        ) : (
          ref.title || 'Community Days event'
        )}{' '}
        on Community Days
        {callUrl && (
          <>
            {' · '}
            <a
              href={callUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              aria-label={`Apply to ${title} (opens in a new tab)`}
            >
              Apply
            </a>
          </>
        )}
        {onSeparate && (
          <>
            {' · '}
            <button
              type="button"
              className="underline disabled:opacity-60"
              disabled={busy}
              onClick={onSeparate}
              title="List the Community Days event on its own again. Your entry keeps its details."
              aria-label={`Separate ${title} from its Community Days event`}
            >
              Separate
            </button>
          </>
        )}
      </dd>
      {event?.costTiers?.length > 0 && (
        <>
          <dt className="text-muted-foreground">Cost to attend</dt>
          <dd>{attendanceCost(event.costTiers)}</dd>
        </>
      )}
      {costs !== NO_COSTS && (
        <>
          <dt className="text-muted-foreground">Your costs</dt>
          <dd>{costs}</dd>
        </>
      )}
      {event?.note?.notes && (
        <>
          <dt className="text-muted-foreground">Your notes for it</dt>
          <dd className="whitespace-pre-wrap break-words">{event.note.notes}</dd>
        </>
      )}
    </>
  );
}

/**
 * A speaking event the owner added by hand (status Idea). The same dates,
 * days left and clash words as a directory row; its notes and its form are
 * the stored entry's own, so Edit opens that entry rather than this tab's
 * status and costs (those belong to directory events).
 */
export function ManualRow({ event, overlap, today, onEdit, onSeparate, busy = false }) {
  const close = callCloseInfo(event.callCloses, today);
  return (
    <li className="space-y-2 rounded-xl border border-border p-4" data-event={event.id}>
      <RowHeader event={event} badge={MANUAL_BADGE} />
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
        {(event.mergedWith ?? []).map((merged) => (
          <MergedWith
            key={merged.ref.id}
            merged={merged}
            title={event.title}
            busy={busy}
            onSeparate={onSeparate && (() => onSeparate(merged.ref.id))}
          />
        ))}
        <dt className="text-muted-foreground">Estimate</dt>
        <dd className="text-muted-foreground">{MANUAL_NO_ESTIMATE}</dd>
      </dl>
      <Overlap overlap={overlap} />
      <div className="flex flex-wrap gap-2">
        <ManualEdit event={event} onEdit={onEdit} />
      </div>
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

/** "Add an event", and the hub's form when it is open on this tab. */
export function ManualEditor({ editor }) {
  if (!editor) return null;
  return (
    <>
      <EditorNotices editor={editor} />
      {editor.isOpen && <EventForm editor={editor} />}
    </>
  );
}
