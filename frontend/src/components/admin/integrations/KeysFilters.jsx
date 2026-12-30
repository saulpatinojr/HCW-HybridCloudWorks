/**
 * The Keys tab's filters: a status strip whose lights are buttons, three
 * pull-downs that take several choices each, the count of what is shown, and
 * one button that clears it all. What each choice means and how many keys it
 * would show is worked out in keysModel.js.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EMPTY_FILTERS, filterOptions, isFiltering, toggled } from './keysModel';
import { StateDot } from './StateDot';

/** One pull-down of tick boxes. Escape, or a press outside it, closes it. */
function FilterMenu({ label, options, chosen, onToggle }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const trigger = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    // A press, or Tab, that lands outside the list closes it behind you.
    const outside = (event) => {
      if (!box.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div ref={box} role="group" aria-label={`${label} filter`} className="relative">
      <Button
        ref={trigger}
        type="button"
        size="sm"
        variant={chosen.length ? 'secondary' : 'outline'}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {label}
        {chosen.length ? ` (${chosen.length})` : ''}
        <ChevronDown className="ml-2 h-4 w-4" />
      </Button>
      <fieldset
        id={id}
        hidden={!open}
        className="absolute inset-x-0 z-20 mt-1 max-h-80 overflow-y-auto rounded-md border bg-popover p-2 text-popover-foreground shadow-md lg:right-auto lg:w-72"
      >
        <legend className="sr-only">Filter by {label.toLowerCase()}</legend>
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-center gap-3 rounded-sm px-2 py-2 text-sm hover:bg-accent pointer-coarse:min-h-(--touch)"
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={chosen.includes(option.value)}
              onChange={() => onToggle(option.value)}
            />
            <span className="min-w-0 flex-1 break-words">{option.label}</span>
            <span className="text-muted-foreground">{option.count}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/** The lights, each a button that shows only its own keys. */
function StatusStrip({ options, chosen, onToggle }) {
  return (
    <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = chosen.includes(option.value);
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={on ? 'secondary' : 'outline'}
            aria-pressed={on}
            onClick={() => onToggle(option.value)}
            className="gap-3"
          >
            {/* The words beside it already say the state. */}
            <span aria-hidden="true" className="flex">
              <StateDot state={option.value} />
            </span>
            {option.label} {option.count}
          </Button>
        );
      })}
    </div>
  );
}

const MENUS = [
  ['type', 'Type'],
  ['vendor', 'Vendor'],
  ['service', 'Service'],
  ['status', 'Status'],
];

export default function KeysFilters({ rows, shown, filters, onChange }) {
  const toggle = (name) => (value) => onChange(toggled(filters, name, value));
  const status = filterOptions(rows, filters, 'status');
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
      <StatusStrip options={status} chosen={filters.status} onToggle={toggle('status')} />
      {/* Below a desktop's width each list opens across this row, so none runs off the screen. */}
      <div className="relative flex flex-wrap items-center gap-2">
        {MENUS.map(([name, label]) => (
          <FilterMenu
            key={name}
            label={label}
            options={name === 'status' ? status : filterOptions(rows, filters, name)}
            chosen={filters[name]}
            onToggle={toggle(name)}
          />
        ))}
        {isFiltering(filters) ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(EMPTY_FILTERS)}>
            <X className="mr-2 h-4 w-4" /> Clear all filters
          </Button>
        ) : null}
        <span role="status" className="text-muted-foreground">
          Showing {shown} of {rows.length} keys
        </span>
      </div>
    </div>
  );
}
