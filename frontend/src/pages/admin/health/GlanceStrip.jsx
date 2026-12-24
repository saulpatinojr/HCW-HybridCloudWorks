/**
 * The filters at the top of Health's Overview: one radio button each, all the same size, each with
 * its state (glanceStates.js). Choosing one shows only its cards; Reset shows them all again. They
 * are the browser's own radio buttons, so the arrow keys move between them.
 */
import React, { useId } from 'react';
import { RotateCcw } from 'lucide-react';
import InfoCard from '@/components/admin/shared/InfoCard';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { OVERVIEW_FILTERS } from './overviewFilter';

function GlanceItem({ id, label, group, active, onSelect, state }) {
  return (
    <label
      className={`flex h-full cursor-pointer flex-col gap-1.5 rounded-lg border px-2.5 py-2 transition-colors focus-within:ring-2 focus-within:ring-ring ${
        active ? 'border-primary bg-primary/10' : 'border-border bg-background hover:border-primary'
      }`}
    >
      <span className="flex items-center gap-2 text-xs font-medium sm:text-sm">
        <input
          type="radio"
          name={group}
          value={id}
          checked={active}
          onChange={() => onSelect(id)}
          className="h-4 w-4 shrink-0 focus-visible:outline-none"
        />
        {label}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <StatusBadge system={state.system} status={state.status} size="xs" />
        {state.detail}
      </span>
    </label>
  );
}

export default function GlanceStrip({ states, filter, onFilter }) {
  const group = useId();
  return (
    <div
      role="group"
      aria-label="Health at a glance"
      className="flex flex-col gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-sm 2xl:flex-row 2xl:items-center"
    >
      <div
        role="radiogroup"
        aria-label="Show only"
        className="grid flex-1 auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
      >
        {OVERVIEW_FILTERS.map(({ id, label }) => (
          <GlanceItem
            key={id}
            id={id}
            label={label}
            group={group}
            active={filter?.id === id}
            onSelect={onFilter}
            state={states[id]}
          />
        ))}
      </div>
      {/* What the tab below is a reading of, one press away (#1951). */}
      <span className="flex shrink-0 items-center justify-end gap-1">
        {/* aria-disabled, not disabled: pressing it must not drop the keyboard's place. */}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-disabled={!filter}
          className={filter ? '' : 'cursor-default opacity-50'}
          onClick={() => filter && onFilter(null)}
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </Button>
        <InfoCard label="About this snapshot" align="end">
          One read of the ops-health snapshot, written by timers that ran without anyone watching.
          Choose an item to see only its cards; Reset shows them all. Degraded also covers anything
          that could not be read or has not been run. Each card says when it was read and how to
          resolve what it shows.
        </InfoCard>
      </span>
      <span className="sr-only" role="status">
        {filter ? `Showing ${filter.label} only.` : 'Showing everything.'}
      </span>
    </div>
  );
}
