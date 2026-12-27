/**
 * A small pull-down with no box round it, for filtering or sorting a list
 * from beside its heading. Its name is for screen readers; what is chosen is
 * the text on the page, so each choice is worded to stand on its own
 * ("All programs", "Sort: name").
 */
import React from 'react';

export default function QuietSelect({ label, value, onChange, options }) {
  return (
    <select
      aria-label={label}
      className="h-8 max-w-full cursor-pointer rounded-md border-0 bg-background px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
