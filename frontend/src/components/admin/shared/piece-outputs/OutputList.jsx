/**
 * The records that link to a piece, grouped by the place that holds them.
 * The outputs panel and the delete warning both draw it, so the two never
 * describe the same thing differently.
 *
 * A place that could not be read is named in a line of its own and is never
 * left to look empty.
 */
import React from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { OUTPUT_PLACES, outputStatus } from './outputPlaces';

/** The same words RelatedPieces uses for a list an older server cannot give. */
export { RELATED_NOT_YET as OUTPUTS_NOT_YET } from '@/components/admin/shared/RelatedPieces';

function OutputBadge({ source, row }) {
  if (source.id === 'pieces') return <StatusBadge size="xs" content={row} />;
  const status = outputStatus(row);
  return status && <StatusBadge size="xs" status={status} />;
}

function OutputRow({ source, row, contentId }) {
  const href = OUTPUT_PLACES[source.id].href?.(row, contentId);
  const title = row.title || row.id;
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      {href ? (
        <AdminLink to={href} className="min-w-0 break-words underline">
          {title}
        </AdminLink>
      ) : (
        <span className="min-w-0 break-words">{title}</span>
      )}
      <OutputBadge source={source} row={row} />
      {row.date && <span className="text-muted-foreground">{String(row.date).slice(0, 10)}</span>}
    </li>
  );
}

/** The places that hold something. */
export const filledSources = (sources) => sources.filter((source) => source.rows?.length > 0);

/** The names of the places that could not be read, or ''. */
export const unreadNames = (sources) =>
  sources
    .filter((source) => source.read !== true)
    .map((source) => OUTPUT_PLACES[source.id].label)
    .join(', ');

export default function OutputList({ sources, contentId }) {
  return filledSources(sources).map((source) => (
    <div key={source.id}>
      <p className="mb-1 text-sm font-medium text-foreground">
        {`${OUTPUT_PLACES[source.id].label} (${source.rows.length}${source.more ? '+' : ''})`}
      </p>
      <ul className="space-y-1" aria-label={OUTPUT_PLACES[source.id].label}>
        {source.rows.map((row) => (
          <OutputRow key={row.id} source={source} row={row} contentId={contentId} />
        ))}
      </ul>
    </div>
  ));
}
