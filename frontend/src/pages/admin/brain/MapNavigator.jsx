import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { NODE_TYPES } from './graphModel';
import { inkOn } from './mapPreferences';

/**
 * The lower panel: every item on the map as a list, the most connected
 * first. Choosing a row selects the item and brings it to the middle of the
 * map; the arrow opens it. It is also the map's text version, for the
 * keyboard and for a screen reader.
 */
export default function MapNavigator({ nodes, neighbors, focusId, onPick, onOpen, fillFor }) {
  const rows = useMemo(
    () =>
      nodes
        .map((node) => ({ node, links: neighbors.get(node.id)?.size || 0 }))
        .sort((a, b) => b.links - a.links || a.node.title.localeCompare(b.node.title)),
    [nodes, neighbors]
  );
  return (
    <table className="w-full table-fixed text-sm" aria-label="Map items">
      <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground shadow-[0_1px_0_hsl(var(--border))]">
        <tr>
          <th scope="col" className="w-14 py-2 pl-4 font-medium">
            Links
          </th>
          <th scope="col" className="py-2 font-medium">
            Title
          </th>
          <th scope="col" className="w-20 py-2 font-medium">
            Type
          </th>
          <th scope="col" className="w-11 py-2">
            <span className="sr-only">Open</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ node, links }) => {
          const fill = fillFor(node);
          return (
            <tr
              key={node.id}
              className={`border-b last:border-0 hover:bg-muted/60 ${node.id === focusId ? 'bg-muted' : ''}`}
            >
              <td className="py-1 pl-4">
                <span
                  className="inline-block w-8 rounded-sm py-0.5 text-center text-xs font-semibold tabular-nums"
                  style={{ background: fill, color: inkOn(fill) }}
                >
                  {links}
                </span>
              </td>
              <td>
                <button
                  type="button"
                  aria-label={`Show ${node.title} on the map`}
                  aria-pressed={node.id === focusId}
                  title={node.title}
                  onClick={() => onPick(node.id)}
                  className="block w-full truncate py-2 pr-3 text-left"
                >
                  {node.title}
                </button>
              </td>
              <td className="truncate text-xs text-muted-foreground">
                {node.type === 'conflict' ? 'Recovery' : NODE_TYPES[node.type]?.label}
              </td>
              <td>
                <button
                  type="button"
                  aria-label={`Open ${node.title}`}
                  title="Open"
                  onClick={() => onOpen(node.id)}
                  className="rounded p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
