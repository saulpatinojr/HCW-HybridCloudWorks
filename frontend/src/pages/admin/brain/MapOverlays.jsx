import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { EDGE_TYPES, NODE_TYPES } from './graphModel';
import { RECENCY_STOPS, UNDATED_COLOR, formatDay } from './recencyScale';
import { TYPE_ICONS } from './GraphParts';

/** How a kind of link is drawn, as a short sample of the line itself. */
function LineSample({ kind }) {
  const suggested = kind === 'suggested';
  return (
    <svg width="26" height="10" aria-hidden="true" className="shrink-0">
      <line
        x1="0"
        y1="5"
        x2={suggested ? 26 : 18}
        y2="5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={suggested ? '3 4' : undefined}
      />
      {!suggested && <path d="M26 5L17 9L17 1Z" fill="currentColor" />}
    </svg>
  );
}

// Open from the start only where it leaves most of the canvas clear.
const roomForFilters = () => window.matchMedia?.('(min-width: 640px)')?.matches ?? true;

/** Over the canvas: which links to draw, how many of each there are, and the view switches. */
export function MapFilters({ kinds, onKinds, counts, switches, theme }) {
  const [startOpen] = useState(roomForFilters);
  return (
    <details
      data-map-filters=""
      open={startOpen}
      className="group z-10 border-b p-3 text-xs sm:absolute sm:left-3 sm:top-3 sm:w-56 sm:rounded-md sm:border"
      style={{ background: theme.glow, borderColor: theme.border, color: theme.text }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
        Links and view
        <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <fieldset className="mt-3 space-y-2">
        <legend className="sr-only">Links</legend>
        {Object.entries(EDGE_TYPES).map(([kind, info]) => (
          <label key={kind} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              aria-label={info.label}
              checked={kinds.includes(kind)}
              onChange={(e) =>
                onKinds((old) =>
                  e.target.checked ? [...old, kind] : old.filter((k) => k !== kind)
                )
              }
            />
            <span className="flex-1">{info.label}</span>
            <LineSample kind={kind} />
            <span className="w-6 text-right tabular-nums" style={{ color: theme.muted }}>
              {counts[kind]}
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: theme.border }}>
        <legend className="sr-only">View</legend>
        {switches.map(([label, checked, onChange]) => (
          <label key={label} className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            {label}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

function RecencyLegend({ range }) {
  const oldest = range ? formatDay(range.min) : '';
  const newest = range ? formatDay(range.max) : '';
  return (
    <>
      <span>Last updated</span>
      <span className="flex items-center gap-2">
        {oldest}
        <span
          role="img"
          aria-label={`Recency scale, oldest ${oldest || 'unknown'} to newest ${newest || 'unknown'}`}
          className="h-1.5 w-28 rounded-full"
          style={{ background: `linear-gradient(90deg, ${RECENCY_STOPS.join(', ')})` }}
        />
        {newest}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: UNDATED_COLOR }} />
        undated
      </span>
    </>
  );
}

/** Under the canvas: what the icons and colours mean, and how much is shown. */
export function MapLegend({ colourBy, colors, range, types, graph, theme }) {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-2.5 text-xs"
      style={{ borderColor: theme.border, background: theme.background, color: theme.muted }}
    >
      {types.map((type) => {
        const Icon = TYPE_ICONS[type];
        return (
          <span className="flex items-center gap-1.5" key={type}>
            <Icon
              className="h-3.5 w-3.5"
              style={{ color: colourBy === 'type' ? colors[type] : theme.text }}
              aria-hidden="true"
            />
            {NODE_TYPES[type].label}
          </span>
        );
      })}
      {colourBy === 'recency' && <RecencyLegend range={range} />}
      <span className="ml-auto tabular-nums">
        {graph.nodes.length} items, {graph.links.length} links
      </span>
    </div>
  );
}
