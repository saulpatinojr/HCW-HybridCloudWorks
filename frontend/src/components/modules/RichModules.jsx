import React from 'react';
import { X, Workflow } from 'lucide-react';
import StatBlock from '../shared/StatBlock';
import { getModuleLayoutClass } from './moduleLayout';

// The Phase 4 rich article modules (pull quote, stat board, comparison,
// timeline, callout) and the diagram module. InlineModules.jsx re-exports
// them and renders them through ModuleContainer.

/** Editor-only edit/delete affordance shared by the rich modules below. */
function ModuleActions({ onEdit = null, onDelete = null, className = '' }) {
  if (!onEdit && !onDelete) return null;
  return (
    <div className={`flex gap-1 ${className}`}>
      {onEdit && (
        <button
          type="button"
          aria-label="Edit module"
          onClick={onEdit}
          className="touch-target p-1 text-sm text-ink-2 hover:text-link"
        >
          ✎
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          aria-label="Delete module"
          onClick={onDelete}
          className="touch-target p-1 text-sm text-ink-2 hover:text-bad"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

/**
 * PullQuoteModule - Editorial pull quote in the Bookerly serif with a
 * provider-accent rule. Light/dark aware, unlike the legacy dark-only frames.
 */
export function PullQuoteModule({
  text,
  attribution = '',
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  return (
    <div className="my-6 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <figure className="relative pl-6">
          <span
            aria-hidden="true"
            className="absolute left-0 top-1 bottom-1 w-1 rounded-full bg-primary"
          />
          <ModuleActions onEdit={onEdit} onDelete={onDelete} className="absolute right-0 top-0" />
          <blockquote className="text-xl md:text-2xl leading-snug text-ink">
            {'“'}
            {text}
            {'”'}
          </blockquote>
          {attribution && (
            <figcaption className="eyebrow-label mt-3 text-ink-2">{attribution}</figcaption>
          )}
        </figure>
      </div>
    </div>
  );
}

/**
 * StatBoardModule - Row of StatBlock glass tiles (2-4). Always full width.
 */
export function StatBoardModule({ stats = [], onEdit = null, onDelete = null }) {
  const statList = (Array.isArray(stats) ? stats : []).filter(Boolean);
  const gridCols = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' };
  return (
    <div className="my-6 w-full transition-all duration-200">
      <ModuleActions onEdit={onEdit} onDelete={onDelete} className="justify-end" />
      <div className={`grid grid-cols-1 gap-4 ${gridCols[statList.length] || 'sm:grid-cols-2'}`}>
        {statList.map((stat, i) => (
          <StatBlock
            key={i}
            value={stat.value}
            label={stat.sublabel ? `${stat.label}, ${stat.sublabel}` : stat.label}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * ComparisonModule - Glass-framed comparison table. Always full width.
 */
export function ComparisonModule({ columns = [], rows = [], onEdit = null, onDelete = null }) {
  const columnList = Array.isArray(columns) ? columns : [];
  const rowList = Array.isArray(rows) ? rows : [];
  return (
    <div className="my-6 w-full transition-all duration-200">
      <ModuleActions onEdit={onEdit} onDelete={onDelete} className="justify-end" />
      <div className="glass rounded-xl overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border bg-low">
              {columnList.map((column, i) => (
                <th key={i} className="eyebrow-label px-4 py-3 text-left text-ink-2">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowList.map((row, rIdx) => (
              <tr key={rIdx} className="border-b border-border last:border-0">
                {(Array.isArray(row) ? row : []).map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-4 py-3 align-top ${
                      cIdx === 0 ? 'font-semibold text-ink' : 'text-ink-2'
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * TimelineModule - Vertical step list with zero-padded
 * markers. Always full width.
 */
export function TimelineModule({ steps = [], onEdit = null, onDelete = null }) {
  const stepList = (Array.isArray(steps) ? steps : []).filter(Boolean);
  return (
    <div className="my-6 w-full transition-all duration-200">
      <ModuleActions onEdit={onEdit} onDelete={onDelete} className="justify-end" />
      <ol className="space-y-0">
        {stepList.map((step, i) => (
          <li key={i} className="relative flex gap-4 pb-6 last:pb-0">
            {i < stepList.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute left-[1.05rem] top-8 bottom-0 w-px bg-tone"
              />
            )}
            <span className="shrink-0 font-semibold tabular-nums text-2xl text-link">
              {String(i + 1).padStart(2, '0')}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="font-semibold text-ink">{step.title}</p>
              {step.body && <p className="mt-1 text-ink-2">{step.body}</p>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * CalloutModule - A labelled panel for asides worth a border.
 */
export function CalloutModule({
  eyebrow = '',
  title,
  body,
  align = 'left',
  paired = false,
  onEdit = null,
  onDelete = null,
}) {
  return (
    <div className="my-6 w-full transition-all duration-200">
      <div className={getModuleLayoutClass(align, paired)}>
        <div className="relative rounded-lg bg-soft p-6 text-on-soft">
          <ModuleActions onEdit={onEdit} onDelete={onDelete} className="absolute right-2 top-2" />
          <p className="m-0 font-semibold">{eyebrow || 'Note'}</p>
          <p className="mt-2 font-semibold text-ink">{title}</p>
          <p className="mt-1">{body}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * DesignModule - Mermaid diagram source. Renders the source in a labelled
 * mono frame; client-side mermaid rendering is backlog. This exists so a
 * design module renders *something* instead of null (the old behavior
 * silently destroyed the diagram on round-trip).
 */
export function DesignModule({ content, onEdit = null, onDelete = null }) {
  return (
    <div className="my-6 w-full transition-all duration-200">
      <div className="relative rounded-lg bg-low p-6">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Workflow className="h-4 w-4 text-primary" />
            <span className="eyebrow-label text-ink-2">Diagram (Mermaid)</span>
          </div>
          <ModuleActions onEdit={onEdit} onDelete={onDelete} />
        </div>
        <pre className="overflow-x-auto rounded-md bg-slate-950 p-4 text-sm text-slate-100">
          <code>{content || ''}</code>
        </pre>
      </div>
    </div>
  );
}
