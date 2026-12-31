/**
 * PieceOutputsPanel: what was made from a piece of content, what points at
 * it, and what a finished piece still lacks. Shown on the review page and on
 * the Editor's Metadata tab.
 *
 * It only reads, and the checklist is advice: nothing here stops a publish.
 * The server works both out each time from the records themselves, so nothing
 * about them is kept on the piece.
 *
 * @param {object} props
 * @param {string} props.contentId the piece's id
 * @param {string} [props.revision] anything that changes when the piece is
 *   saved (its `updatedAt`), so the panel reads again after a save
 */
import React, { useCallback, useId, useMemo } from 'react';
import { CheckCircle2, CircleDashed, CircleHelp, Loader2 } from 'lucide-react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import OutputList, { OUTPUTS_NOT_YET, filledSources, unreadNames } from './OutputList';
import { CHECKLIST_LINES, NO_OUTPUTS, loadPieceOutputs } from './outputPlaces';

export const PANEL_HEADING = 'Made from this piece';
export const CHECKLIST_HEADING = 'Checklist';
export const NOTHING_MADE = 'Nothing has been made from this piece yet.';
export const READ_FAILED = 'Could not read what was made from this piece. Try again in a moment.';
const ABOUT =
  'Everything on the site that was made from this piece or points at it. The checklist is advice: a piece can be published without it.';

const describeError = () => READ_FAILED;

/** Each state's icon, colour and the word a screen reader hears. */
const STATES = Object.freeze({
  done: { Icon: CheckCircle2, className: 'text-ok', word: 'Done' },
  missing: { Icon: CircleDashed, className: 'text-muted-foreground', word: 'Missing' },
  unknown: { Icon: CircleHelp, className: 'text-warn', word: 'Not read' },
});

function ChecklistLine({ entry, contentId }) {
  const { label, href } = CHECKLIST_LINES[entry.id];
  const { Icon, className, word } = STATES[entry.state] || STATES.unknown;
  return (
    <li className="flex items-center gap-2 text-sm">
      <Icon className={`h-4 w-4 shrink-0 ${className}`} aria-hidden="true" />
      {entry.state === 'missing' && href ? (
        <AdminLink to={href(contentId)}>{label}</AdminLink>
      ) : (
        <span>{label}</span>
      )}
      <span className="text-muted-foreground">{word}</span>
    </li>
  );
}

function Checklist({ lines, contentId }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-sm font-medium text-foreground">{CHECKLIST_HEADING}</p>
      <ul className="grid gap-1 sm:grid-cols-2" aria-label={CHECKLIST_HEADING}>
        {lines.map((entry) => (
          <ChecklistLine key={entry.id} entry={entry} contentId={contentId} />
        ))}
      </ul>
    </div>
  );
}

function Outputs({ data, contentId }) {
  const unread = unreadNames(data.sources);
  const empty = filledSources(data.sources).length === 0;
  return (
    <>
      <Checklist lines={data.checklist} contentId={contentId} />
      <OutputList sources={data.sources} contentId={contentId} />
      {empty && !unread && <p className="mb-0 text-sm text-muted-foreground">{NOTHING_MADE}</p>}
      {unread && <p className="mb-0 text-sm text-warn">{`Not read: ${unread}.`}</p>}
    </>
  );
}

function PanelBody({ read, contentId }) {
  if (read.loading) {
    return (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading…
      </p>
    );
  }
  if (read.error) {
    return (
      <p role="alert" className="mb-0 text-sm text-destructive">
        {read.error}
      </p>
    );
  }
  if (!read.data.supported) {
    return <p className="mb-0 text-sm text-muted-foreground">{OUTPUTS_NOT_YET}</p>;
  }
  return <Outputs data={read.data} contentId={contentId} />;
}

export default function PieceOutputsPanel({ contentId, revision = '' }) {
  const headingId = useId();
  // `revision` is not sent. A new one makes a new `piece`, so a new `load`,
  // and the panel reads again.
  const piece = useMemo(() => ({ id: contentId, revision }), [contentId, revision]);
  const load = useCallback(() => loadPieceOutputs(piece.id), [piece]);
  const read = useGuardedLoad(load, {
    enabled: Boolean(contentId),
    empty: NO_OUTPUTS,
    describeError,
  });
  return (
    <section
      className="space-y-3 rounded-xl border border-border p-4 md:p-6"
      aria-labelledby={headingId}
    >
      <SectionHeading id={headingId} title={PANEL_HEADING}>
        {ABOUT}
      </SectionHeading>
      <PanelBody read={read} contentId={contentId} />
    </section>
  );
}
