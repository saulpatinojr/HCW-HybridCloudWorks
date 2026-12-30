/** The year a session was created, in its coloured box (yearColors.js). Nothing when there is no year. */
import React from 'react';
import { yearColor } from './yearColors';

const NO_COLOUR = 'border-border bg-muted text-foreground';

export default function YearBox({ year }) {
  if (!year) return null;
  const colour = yearColor(year);
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-sm font-bold ${colour?.className ?? NO_COLOUR}`}
      data-year-colour={colour?.name ?? 'none'}
    >
      <span className="sr-only">Created in </span>
      {year}
    </span>
  );
}
