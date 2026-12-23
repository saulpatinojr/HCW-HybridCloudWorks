/**
 * The two event tables (#573), moved from SpeakingEventsPage.jsx: Sessionize
 * events with their stored override, and manual (stored-only) entries. Each
 * tab passes the rows it owns; Past adds a column of slide and event links.
 * Every row shows its status through the shared StatusBadge (ADR 0033 §2).
 * A talk's technologies are chips under its name, not a column of their own
 * (owner decision 2026-12-04, #1967): the tables were already wide.
 */

import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TechnologyChips from '@/components/admin/shared/TechnologyChips';
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ImageOff,
  Link as LinkIcon,
  Loader2,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  formatShortDate,
  httpUrl,
  manualRowStatus,
  safeString,
  sessionizeRowStatus,
  speakingStatusInfo,
} from './eventModel';
import { DIRECTORY } from './eventDuplicates';
import { separateFrom } from './eventMerge';
import { QuickDisplay, QuickStatus } from './TalkQuickEdit';
import { hasHiddenSession, sessionIsListed } from '@/lib/speakingPage';

const TH = 'text-left px-4 py-2.5 font-medium text-muted-foreground';

// A plain heading over a table of events. Named apart from the shared
// SectionHeading (shared/CardHeading.jsx), which draws a question mark, so an
// editor's auto-import cannot pick the wrong one (#2054, item 5).
export function TableGroupHeading({ children }) {
  return (
    <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3">
      {children}
    </h2>
  );
}

/** `label` names the row, so each delete control has its own accessible name. */
function DeleteButton({ docId, editor, label }) {
  const busy = editor.deleting === docId;
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-xs text-destructive hover:text-destructive"
      onClick={() => editor.requestRemove(docId)}
      disabled={busy}
      aria-label={label}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
    </Button>
  );
}

/** A stored talk's sessions that the public pages may list. */
const listedSessions = (fd) =>
  (Array.isArray(fd?.sessions) ? fd.sessions : []).filter(sessionIsListed);

/**
 * A talk's slides link: its own, then the first listed session's. With a
 * session held back the talk's own link is passed over, because it may be
 * that session's slides.
 */
function slidesOf(fd, listed) {
  const own = hasHiddenSession(fd) ? null : httpUrl(fd?.presentationUrl);
  return own || httpUrl(listed[0]?.slidesUrl);
}

/** Slides and event page, as links, for a delivered session. */
export function LinksCell({ fd }) {
  // Only http(s) becomes a link: a stored `javascript:` value must not run.
  // Only from sessions a visitor may see (lib/speakingPage.js): what the public pages link.
  const listed = listedSessions(fd);
  const slides = slidesOf(fd, listed);
  const video = httpUrl(listed.find((s) => httpUrl(s.videoUrl))?.videoUrl);
  const event = httpUrl(fd?.eventUrl);
  if (!slides && !event && !video) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      {slides && (
        <a href={slides} target="_blank" rel="noopener noreferrer" className="underline">
          Slides
        </a>
      )}
      {video && (
        <a href={video} target="_blank" rel="noopener noreferrer" className="underline">
          Recording
        </a>
      )}
      {event && (
        <a href={event} target="_blank" rel="noopener noreferrer" className="underline">
          Event page
        </a>
      )}
    </div>
  );
}

/**
 * Whether a talk has a stored record of its own ("Enriched") or is read from
 * the speaker directory alone ("API only"). Both are kinds of row, not
 * states, so both are grey: one has a tick, the other has none.
 */
export function OverrideCell({ fd }) {
  if (!fd) {
    return (
      <Badge variant="outline" className="text-xs text-muted-foreground w-fit">
        API only
      </Badge>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Badge variant="outline" className="text-xs text-foreground w-fit gap-1">
        <Check className="h-3 w-3" aria-hidden="true" /> Enriched
      </Badge>
      <div className="flex gap-1.5">
        {/* "No image" is a different icon, not the same one drawn faintly. */}
        {fd.eventImageUrl ? (
          <ImageIcon className="h-3 w-3 text-muted-foreground" title="Has image" />
        ) : (
          <ImageOff className="h-3 w-3 text-muted-foreground" title="No image" />
        )}
        {fd.eventUrl && (
          <LinkIcon className="h-3 w-3 text-muted-foreground" title="Has event URL" />
        )}
        {fd.presentationUrl && (
          <ExternalLink className="h-3 w-3 text-muted-foreground" title="Has presentation" />
        )}
        {fd.display === false && (
          <Badge variant="outline" className="text-xs text-muted-foreground ml-0.5">
            hidden publicly
          </Badge>
        )}
      </div>
    </div>
  );
}

// The row being edited: a grey fill and a dark edge, so it is told apart by
// an edge and not by a shade alone. The edge is on the row's cells, because
// some browsers do not draw an outline or a border on a table row itself.
export const EDITING_ROW =
  'bg-muted [&>td]:border-y [&>td]:border-muted-foreground [&>td:first-child]:border-l [&>td:last-child]:border-r';

/**
 * "Show on site" as the row shows it. It is the stored setting, not proof the
 * talk is on the public page (that page reads the last published snapshot),
 * so it is a kind and is grey. The two differ by their icon and their word.
 */
export function DisplayBadge({ shown }) {
  const Icon = shown ? Eye : EyeOff;
  return (
    <Badge
      variant="outline"
      className={`text-xs w-fit gap-1 ${shown ? 'text-foreground' : 'text-muted-foreground'}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" /> {shown ? 'Visible' : 'Hidden'}
    </Badge>
  );
}

function SessionizeRow({ ev, editor, showLinks }) {
  const fd = ev._storedDoc;
  const isEditing = editor.editingEvent?.id === ev.id;
  return (
    <tr className={`transition-colors ${isEditing ? EDITING_ROW : 'hover:bg-muted/30'}`}>
      <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{ev.id}</td>
      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
        {formatShortDate(fd?.date || ev.date)}
      </td>
      <td className="px-4 py-3">
        <div className="font-medium leading-snug">{ev.name}</div>
        {fd?.description && (
          <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{fd.description}</div>
        )}
        <TechnologyChips values={fd?.technologies} />
      </td>
      <td className="px-4 py-3">
        <StatusBadge size="xs" status={speakingStatusInfo(sessionizeRowStatus(ev))} />
      </td>
      <td className="px-4 py-3 text-muted-foreground hidden lg:table-cell text-xs max-w-44 truncate">
        {safeString(fd?.location) || safeString(ev.location) || '—'}
      </td>
      <td className="px-4 py-3">
        <OverrideCell fd={fd} />
      </td>
      {showLinks && (
        <td className="px-4 py-3">
          <LinksCell fd={fd} />
        </td>
      )}
      <td className="px-4 py-3 text-right">
        <div className="flex items-center gap-1 justify-end">
          <Button
            size="sm"
            variant={fd ? 'ghost' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => editor.openEnrich(ev)}
            disabled={isEditing}
          >
            <Pencil className="h-3 w-3 mr-1" />
            {fd ? 'Edit' : 'Enrich'}
          </Button>
          {fd && (
            <DeleteButton
              docId={fd._docId}
              editor={editor}
              label={`Delete stored override for ${safeString(ev.name) || `Sessionize #${ev.id}`}`}
            />
          )}
        </div>
      </td>
    </tr>
  );
}

export function SessionizeEventsTable({ rows, editor, showLinks = false }) {
  return (
    <div className="rounded-xl border border-border overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>
            <th className={`${TH} w-16`}>ID</th>
            <th className={`${TH} w-28`}>Date</th>
            <th className={TH}>Event Name</th>
            <th className={`${TH} w-28`}>Status</th>
            <th className={`${TH} hidden lg:table-cell w-44`}>Location</th>
            <th className={`${TH} w-28`}>Stored override</th>
            {showLinks && <th className={`${TH} w-28`}>Links</th>}
            <th className="px-4 py-2.5 w-24" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((ev) => (
            <SessionizeRow key={ev.id} ev={ev} editor={editor} showLinks={showLinks} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Status and Display of a manual entry: controls that save at once when the
 * table is given the hub's editor (`editor.quick`), else plain badges.
 */
function StateCells({ fd: stored, editor }) {
  const { quick } = editor;
  const fd = quick ? quick.withPending(stored) : stored;
  const status = manualRowStatus(fd);
  const shown = Boolean(fd.display);
  const display = <DisplayBadge shown={shown} />;
  const controls = quick && {
    name: safeString(fd.eventName) || safeString(fd.name) || fd._docId,
    busy: quick.busyIds.has(fd._docId),
    locked: editor.editingId === fd._docId,
  };
  return (
    <>
      <td className="px-4 py-3">
        {controls ? (
          <QuickStatus
            {...controls}
            status={status}
            onChange={(next) => quick.change(stored, { status: next })}
          />
        ) : (
          <StatusBadge size="xs" status={speakingStatusInfo(status)} />
        )}
      </td>
      <td className="px-4 py-3">
        {controls ? (
          <QuickDisplay
            {...controls}
            shown={shown}
            onChange={(next) => quick.change(stored, { display: next })}
          >
            {display}
          </QuickDisplay>
        ) : (
          display
        )}
      </td>
    </>
  );
}

/**
 * The entries a manual entry was merged with (eventMerge.js), by name. One
 * from the directory can be separated again here, whatever the entry's status.
 */
function MergedNames({ fd, editor }) {
  const refs = Array.isArray(fd.mergedFrom) ? fd.mergedFrom : [];
  const { quick } = editor;
  const busy = Boolean(quick?.busyIds.has(fd._docId)) || editor.editingId === fd._docId;
  return refs.map((ref) => {
    const name = safeString(ref?.title) || 'another entry';
    return (
      <div key={`${ref?.source}:${ref?.id}`} className="mt-0.5 text-xs text-muted-foreground">
        Merged with {name}
        {quick && ref?.source === DIRECTORY && (
          <>
            {' · '}
            <button
              type="button"
              className="underline disabled:opacity-60"
              disabled={busy}
              onClick={() => quick.change(fd, separateFrom(fd, ref.id))}
              title="List the Community Days event on its own again. Your entry keeps its details."
              aria-label={`Separate ${safeString(fd.eventName) || safeString(fd.name) || fd._docId} from ${name}`}
            >
              Separate
            </button>
          </>
        )}
      </div>
    );
  });
}

function ManualRow({ fd, editor, showLinks }) {
  return (
    <tr className="hover:bg-muted/30 transition-colors">
      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
        {formatShortDate(fd.date)}
      </td>
      <td className="px-4 py-3 font-medium">
        {fd.eventName || fd.name || '—'}
        {fd.cfpDeadline && (
          <div className="text-xs text-muted-foreground mt-0.5">
            CFP closes {formatShortDate(fd.cfpDeadline)}
          </div>
        )}
        <MergedNames fd={fd} editor={editor} />
        <TechnologyChips values={fd.technologies} />
      </td>
      <StateCells fd={fd} editor={editor} />
      {showLinks && (
        <td className="px-4 py-3">
          <LinksCell fd={fd} />
        </td>
      )}
      <td className="px-4 py-3 text-right">
        <div className="flex items-center gap-1 justify-end">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2.5 text-xs"
            onClick={() => editor.openEditManual(fd)}
          >
            <Pencil className="h-3 w-3 mr-1" /> Edit
          </Button>
          <DeleteButton
            docId={fd._docId}
            editor={editor}
            label={`Delete manual entry ${safeString(fd.eventName) || safeString(fd.name) || fd._docId}`}
          />
        </div>
      </td>
    </tr>
  );
}

export function ManualEntriesTable({ rows, editor, showLinks = false }) {
  return (
    <div className="rounded-xl border border-border overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>
            <th className={`${TH} w-28`}>Date</th>
            <th className={TH}>Name</th>
            <th className={`${TH} w-28`}>Status</th>
            <th className={TH}>Display</th>
            {showLinks && <th className={TH}>Links</th>}
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((fd) => (
            <ManualRow key={fd._docId} fd={fd} editor={editor} showLinks={showLinks} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
