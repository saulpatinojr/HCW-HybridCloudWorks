/**
 * Stored recordings: the transcripts kept in this site's own store (pasted
 * ones, copies made by Create Content, and uploads Plaud transcribed), each
 * with "Script this" and, since #1951 phase 4, an "In the pipeline" box: the
 * pieces written from the recording and the two ways to start one.
 *
 * `?recording=<id>` (LINK_PARAMS.recording) opens one recording: its card is
 * marked, scrolled into view and its box is open. That is where the "sent
 * from" chip on a piece links back to (lib/pageLinks.js), and where Create
 * Content on a Plaud recording lands after storing its copy.
 *
 * The parameter is read from the router, not from `window.location` as
 * useLinkedItem does, because Create Content sets it with the router while
 * the Page is open and the card it names mounts a moment later.
 *
 * Moved out of RecordingsTab.jsx, which re-exports it, to keep that file
 * under Qlty's complexity limit.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { LINKED_CLASS } from '@/hooks/useLinkedItem';
import { getJSON } from '@/lib/api';
import { LINK_PARAMS } from '@/lib/itemLinks';
import { fmtDate, fmtDuration, sourceLabel, storedStatusText } from './recordingView';
import { ScriptThisButton } from './shared';
import MakeClassButton from './MakeClassButton';
import RecordingPipeline from './RecordingPipeline';

/** How many stored recordings the list reads, newest first. */
export const STORED_LIST_LIMIT = 50;

/** The summary kept with a recording (Plaud's own, or one typed in). Closed until asked for. */
function RecordingSummary({ text }) {
  const summary = typeof text === 'string' ? text.trim() : '';
  if (!summary) return null;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">Summary kept with it</summary>
      <p className="mb-0 mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 leading-relaxed">
        {summary}
      </p>
    </details>
  );
}

function StoredRecordingCard({ rec, linked, onScriptThis, scripting }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(linked);
  const [wasLinked, setWasLinked] = useState(linked);
  const panelId = useId();

  // A link that names this card opens its box, also when the link arrives
  // after the card is on screen (adjusted while rendering, React's pattern
  // for state that follows a prop), and brings the card into view.
  if (linked !== wasLinked) {
    setWasLinked(linked);
    if (linked) setOpen(true);
  }
  useEffect(() => {
    if (linked) ref.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [linked]);

  const busy = scripting === `stored:${rec.id}`;
  const status = storedStatusText(rec.status);
  const name = rec.title || rec.id;

  return (
    <Card
      ref={ref}
      className={linked ? LINKED_CLASS : ''}
      {...(linked ? { 'data-linked': 'true', 'aria-current': 'true' } : {})}
    >
      <CardContent className="p-3 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex-1 min-w-0">
            <p className="mb-0 text-sm font-medium truncate" title={name}>
              {name}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary">{sourceLabel(rec.source)}</Badge>
              {status && <span>{status}</span>}
              {(rec.durationMs || rec.duration) > 0 && (
                <span>{fmtDuration(rec.durationMs || rec.duration)}</span>
              )}
              <span>{fmtDate(rec.createdAt)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 self-start lg:shrink-0">
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs px-2"
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={`In the pipeline: ${name}`}
              onClick={() => setOpen((was) => !was)}
            >
              {open ? (
                <ChevronDown className="mr-1 h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronRight className="mr-1 h-3 w-3" aria-hidden="true" />
              )}
              In the pipeline
            </Button>
            <ScriptThisButton
              label={name}
              payload={{ storedRecordingId: rec.id }}
              busyKey={`stored:${rec.id}`}
              busy={busy}
              onScriptThis={onScriptThis}
            />
            <MakeClassButton label={name} recording={{ storedRecordingId: rec.id }} />
          </div>
        </div>
        <RecordingSummary text={rec.summary} />
        {/* Read only once opened: one list request per recording opened,
            not one per recording on the page. */}
        <div id={panelId} hidden={!open}>
          {open && <RecordingPipeline recording={rec} />}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * The stored copy of one Plaud recording in a list, or null. Create Content
 * opens this copy rather than storing another, so every piece written from a
 * Plaud recording stays under one copy (review of #1951 phase 4).
 */
export function storedCopyOf(items, plaudId) {
  if (!plaudId) return null;
  return (items || []).find((rec) => rec?.plaudId === plaudId) || null;
}

export function StoredRecordings({ onScriptThis, scripting, reloadKey, onLoaded }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  // The reloadKey of the last read that finished, and whether it failed: a
  // linked recording is "missing" only once the read that would show it is in.
  const [readKey, setReadKey] = useState(null);
  const [failed, setFailed] = useState(false);
  const [searchParams] = useSearchParams();
  const linked = searchParams.get(LINK_PARAMS.recording);

  useEffect(() => {
    let cancelled = false;
    // No setLoading(true) here: the initial state is loading, and a reload
    // keeps the stale list on screen rather than flashing empty.
    (async () => {
      try {
        const res = await getJSON(`cms/recordings?limit=${STORED_LIST_LIMIT}`);
        if (cancelled) return;
        const next = Array.isArray(res?.items) ? res.items : [];
        setItems(next);
        setFailed(false);
        onLoaded?.(next);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setReadKey(reloadKey);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // onLoaded is a notice to the parent, not an input to the read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const readIn = !loading && readKey === reloadKey;
  const linkedMissing = readIn && !failed && linked && !items.some((rec) => rec.id === linked);

  return (
    <div className="space-y-2">
      <SectionHeading title="Stored recordings">
        Transcripts kept in this site&apos;s own store: pasted ones, copies made by Create Content,
        and uploads Plaud Embedded transcribed. Each can be scripted, and In the pipeline lists and
        starts the pieces written from it.
      </SectionHeading>
      {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      {linkedMissing && (
        <p className="text-xs text-muted-foreground" role="status">
          The linked recording is not among the {STORED_LIST_LIMIT} newest stored recordings.
        </p>
      )}
      {readIn && failed && (
        <p className="text-xs text-destructive" role="alert">
          Could not read the stored recordings.
        </p>
      )}
      {readIn && !failed && items.length === 0 && (
        <p className="text-xs text-muted-foreground">Nothing stored yet.</p>
      )}
      <div className="space-y-2">
        {items.map((rec) => (
          <StoredRecordingCard
            key={rec.id}
            rec={rec}
            linked={Boolean(linked) && rec.id === linked}
            onScriptThis={onScriptThis}
            scripting={scripting}
          />
        ))}
      </div>
    </div>
  );
}

export default StoredRecordings;
