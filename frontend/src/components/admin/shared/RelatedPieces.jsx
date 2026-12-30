/**
 * RelatedPieces: the live pieces that say they cover one record.
 *
 * A piece keeps what it covers on itself (lib/relations.js). This box is
 * the other direction: on a talk, a certification, a lab or a design, which
 * published pieces name it? It saves a search of Live Pages.
 *
 * It only reads. A piece is added to the list by naming the record on the
 * piece's own review page (RelationsEditor).
 *
 * The read needs a server that knows the question. An older one is told
 * apart by its answer (lib/relations.js loadRelatedPieces), and the box
 * then says the list is not available yet; it never shows every live piece
 * as if each named the record.
 */
import React, { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import RecordLink from '@/components/admin/shared/RecordLink';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { loadRelatedPieces } from '@/lib/relations';

export const RELATED_HEADING = 'Live pieces';
export const RELATED_EMPTY = 'No live piece names this record yet.';
export const RELATED_NOT_YET = 'This list needs the next server update.';
const describeError = () => 'Could not read the live pieces. Try again in a moment.';
const NOTHING = Object.freeze({ supported: true, rows: [] });

function PieceRow({ piece }) {
  const title = String(piece.title || '').trim() || piece.id;
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-border p-2 text-sm">
      {piece.url ? (
        <RecordLink href={piece.url} title={`Opens ${title} on the site`}>
          {title}
        </RecordLink>
      ) : (
        <span>{title}</span>
      )}
      {piece.date && <span className="text-muted-foreground">{piece.date}</span>}
    </li>
  );
}

function RelatedBody({ read, emptyText }) {
  if (read.pending) {
    return (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading the live pieces…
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
    return <p className="mb-0 text-sm text-muted-foreground">{RELATED_NOT_YET}</p>;
  }
  if (read.data.rows.length === 0) {
    return <p className="mb-0 text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ul className="space-y-1" data-testid="related-pieces">
      {read.data.rows.map((piece) => (
        <PieceRow key={piece.id} piece={piece} />
      ))}
    </ul>
  );
}

/**
 * @param {object} props
 * @param {string} props.source the record's source id (lib/relations.js RELATION_SOURCE_IDS)
 * @param {string} props.id the record's id in that source
 * @param {string} [props.intro] one line under the heading, in the Page's own words
 * @param {string} [props.emptyText] what the box says when no live piece names the record
 */
export default function RelatedPieces({ source, id, intro, emptyText = RELATED_EMPTY }) {
  const load = useCallback(() => loadRelatedPieces(source, id), [source, id]);
  const read = useGuardedLoad(load, {
    enabled: Boolean(source && id),
    empty: NOTHING,
    describeError,
  });
  return (
    <section className="rounded-md border border-border p-3" aria-label={RELATED_HEADING}>
      <h4 className="mb-2 text-base font-semibold text-foreground">{RELATED_HEADING}</h4>
      {intro && <p className="mb-2 text-sm text-muted-foreground">{intro}</p>}
      <RelatedBody read={read} emptyText={emptyText} />
    </section>
  );
}
