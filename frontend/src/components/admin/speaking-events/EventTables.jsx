/**
 * The talks as rows (#573): Sessionize events with what is stored for them,
 * and talks added by hand, in one list by date, drawn with the shared Rows.
 * Each row says when, what, where it stands and whether visitors see it. A
 * delivered talk adds its slides, recording and event page as links. A talk's
 * technologies are chips under its name (owner decision 2026-12-04, #1967).
 */

import React from 'react';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import TechnologyChips from '@/components/admin/shared/TechnologyChips';
import { Row, Rows } from '@/components/admin/shared/Rows';
import { hasHiddenSession, sessionIsListed } from '@/lib/speakingPage';
import { Eye, EyeOff, Loader2, Trash2 } from 'lucide-react';
import { QuickDisplay, QuickStatus } from './TalkQuickEdit';
import { DIRECTORY } from './eventDuplicates';
import { separateFrom } from './eventMerge';
import {
  formatLongDate,
  httpUrl,
  manualRowStatus,
  parseDateValue,
  safeString,
  sessionizeRowStatus,
  speakingStatusInfo,
} from './eventModel';

/** `label` names the row, so each delete control has its own accessible name. */
function DeleteButton({ docId, editor, label }) {
  const busy = editor.deleting === docId;
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      className="text-destructive hover:text-destructive"
      onClick={() => editor.requestRemove(docId)}
      disabled={busy}
      aria-label={label}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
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

const LINK = 'font-semibold text-link underline decoration-1 underline-offset-4';

/** Slides, recording and event page, as links, for a delivered talk. */
export function TalkLinks({ fd, website }) {
  // Only http(s) becomes a link: a stored `javascript:` value must not run.
  // Only from sessions a visitor may see (lib/speakingPage.js): what the public pages link.
  const listed = listedSessions(fd);
  const links = [
    ['Slides', slidesOf(fd, listed)],
    ['Recording', httpUrl(listed.find((s) => httpUrl(s.videoUrl))?.videoUrl)],
    ['Event page', httpUrl(fd?.eventUrl) || httpUrl(website)],
  ].filter(([, href]) => href);
  if (links.length === 0) return null;
  return (
    <p className="m-0 mt-1 flex flex-wrap gap-x-4">
      {links.map(([label, href]) => (
        <a key={label} className={LINK} href={href} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ))}
    </p>
  );
}

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });

/** "January 14" over "2027", or that there is no date yet. */
function When({ date }) {
  const day = parseDateValue(date);
  if (!day) return <span className="text-ink-2">No date yet</span>;
  return (
    <>
      {DAY.format(day)}
      <span className="font-normal text-ink-2 lg:block"> {day.getFullYear()}</span>
    </>
  );
}

/**
 * Whether visitors get the talk, in words and an icon. It is what is saved: the
 * page changes at the next publish. A talk that is switched on while its
 * status keeps it off (an idea, a proposal, a no) says so.
 */
export function OnSite({ on, status }) {
  const shown = on && sessionIsListed({ status });
  const Icon = shown ? Eye : EyeOff;
  const words = on && !shown ? 'Not on your site yet' : 'Not on your site';
  return (
    <span className="inline-flex items-center gap-2">
      <Icon className="h-4 w-4" aria-hidden="true" />
      {shown ? 'On your site' : words}
    </span>
  );
}

/** The one line under the name: what it is about, and where. */
const aboutLine = (fd, location) =>
  [safeString(fd?.topic), safeString(fd?.location) || safeString(location)]
    .filter(Boolean)
    .join(', ');

function SessionizeRow({ ev, editor, showLinks }) {
  const fd = ev._storedDoc;
  const status = sessionizeRowStatus(ev);
  const name = safeString(ev.name) || `Sessionize #${ev.id}`;
  return (
    <Row
      lead={<When date={fd?.date || ev.date} />}
      title={name}
      facts={
        <>
          <StatusBadge status={speakingStatusInfo(status)} />
          <OnSite on={fd?.display !== false} status={status} />
        </>
      }
      actions={
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => editor.openEnrich(ev)}
            aria-label={`Edit ${name}`}
          >
            Edit
          </Button>
          {fd && (
            <DeleteButton
              docId={fd._docId}
              editor={editor}
              label={`Delete what you added to ${name}`}
            />
          )}
        </>
      }
    >
      {aboutLine(fd, ev.location)}
      {!fd && <p className="m-0">Straight from Sessionize. You have added nothing yet.</p>}
      <TechnologyChips values={fd?.technologies} />
      {showLinks && <TalkLinks fd={fd} website={ev.website} />}
    </Row>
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
      <div key={`${ref?.source}:${ref?.id}`} className="mt-0.5 text-sm text-muted-foreground">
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

/**
 * Status and "On your site" of a talk added by hand: controls that save at
 * once when the list is given the hub's editor (`editor.quick`), else words.
 */
function ManualFacts({ fd: stored, editor, name }) {
  const { quick } = editor;
  const fd = quick ? quick.withPending(stored) : stored;
  const status = manualRowStatus(fd);
  const shown = Boolean(fd.display);
  const words = <OnSite on={shown} status={status} />;
  if (!quick) {
    return (
      <>
        <StatusBadge status={speakingStatusInfo(status)} />
        {words}
      </>
    );
  }
  const controls = {
    name,
    busy: quick.busyIds.has(fd._docId),
    locked: editor.editingId === fd._docId,
  };
  return (
    <>
      <QuickStatus
        {...controls}
        status={status}
        onChange={(next) => quick.change(stored, { status: next })}
      />
      <QuickDisplay
        {...controls}
        shown={shown}
        onChange={(next) => quick.change(stored, { display: next })}
      >
        {words}
      </QuickDisplay>
    </>
  );
}

function ManualRow({ fd, editor, showLinks }) {
  const name = safeString(fd.eventName) || safeString(fd.name) || fd._docId;
  return (
    <Row
      lead={<When date={fd.date} />}
      title={name}
      facts={<ManualFacts fd={fd} editor={editor} name={name} />}
      actions={
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => editor.openEditManual(fd)}
            aria-label={`Edit ${name}`}
          >
            Edit
          </Button>
          <DeleteButton docId={fd._docId} editor={editor} label={`Delete ${name}`} />
        </>
      }
    >
      {aboutLine(fd)}
      {fd.cfpDeadline && (
        <p className="m-0">The call for speakers closes {formatLongDate(fd.cfpDeadline)}.</p>
      )}
      <MergedNames fd={fd} editor={editor} />
      <TechnologyChips values={fd.technologies} />
      {showLinks && <TalkLinks fd={fd} />}
    </Row>
  );
}

/**
 * @param {object} props
 * @param {string} props.label names the list
 * @param {object[]} props.rows Sessionize events (with `_storedDoc`) and stored talks, in order
 */
export function TalkRows({ label, rows, editor, showLinks = false }) {
  return (
    <Rows label={label}>
      {rows.map((row) =>
        Object.hasOwn(row, '_storedDoc') ? (
          <SessionizeRow key={`s-${row.id}`} ev={row} editor={editor} showLinks={showLinks} />
        ) : (
          <ManualRow key={row._docId} fd={row} editor={editor} showLinks={showLinks} />
        )
      )}
    </Rows>
  );
}
