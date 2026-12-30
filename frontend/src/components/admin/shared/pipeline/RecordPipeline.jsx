/**
 * "In the pipeline" for one record on a Page (#1886): the pieces that Page
 * started for the record, the stage each is at, and "Draft a piece" to start
 * another. A Page with nothing of its own to add to a piece (Speaking,
 * Certifications) uses this box as it is; Ambassador, which files a live piece
 * as evidence, builds its own around the same two parts.
 *
 * Render it outside any <form>: the button's dialog has a form of its own,
 * and React passes a submit up through the component tree, portal or not.
 *
 * `actions` adds a Page's own way to start a piece beside "Draft a piece"
 * (the Recording hub's "Draft with AI", which also lands in the Pipeline
 * with the same reference), so the box stays the one place a record's
 * pieces are started and listed. `renderNote(pieces)` adds a line of the
 * Page's own above the list, given what the list read (the Recording hub's
 * link to a draft made before the list existed). `draft` is what "Draft a
 * piece" opens with, `{ suggestedTitle, body }`, when the Page has an outline
 * for it (the Cert tracker's "how I passed").
 */
import React from 'react';
import PipelinePieces, { usePipelinePieces } from './PipelinePieces';
import SendToPipelineButton from './SendToPipelineButton';

/**
 * @param {{
 *   originRef: { page: string, id: string },
 *   recordLabel: string,
 *   intro: string,
 *   emptyText: string,
 *   draft?: { suggestedTitle?: string, body?: string },
 *   actions?: React.ReactNode,
 *   renderNote?: (pieces: ReturnType<typeof usePipelinePieces>) => React.ReactNode,
 * }} props
 */
export default function RecordPipeline({
  originRef,
  recordLabel,
  intro,
  emptyText,
  draft,
  actions,
  renderNote,
}) {
  const pieces = usePipelinePieces(originRef);
  return (
    <section
      className="rounded-md border border-border p-3"
      data-testid="record-pipeline"
      aria-label="In the pipeline"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-base font-semibold text-foreground">In the pipeline</h4>
        <div className="flex flex-wrap gap-2">
          <SendToPipelineButton
            originRef={originRef}
            recordLabel={recordLabel}
            ariaLabel={`Draft a piece for ${recordLabel}`}
            {...draft}
          />
          {actions}
        </div>
      </div>
      <p className="mb-2 text-sm text-muted-foreground">{intro}</p>
      {renderNote?.(pieces)}
      <PipelinePieces pieces={pieces} emptyText={emptyText} />
    </section>
  );
}
