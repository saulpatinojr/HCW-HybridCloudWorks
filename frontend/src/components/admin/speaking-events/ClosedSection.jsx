/**
 * The "Declined and not going" section of Future Events, and the line on each
 * of its rows that says when the row is taken off (the rule is in
 * closedEvents.js). The rows are the same ones the main list draws, so a
 * status can be changed back from here.
 */
import React from 'react';
import { SectionHeading as InfoHeading } from '@/components/admin/shared/CardHeading';
import { formatDay } from './applyModel';
import { DAYS_KEPT, hasLeft, leavesOn } from './closedEvents';

/** When a closed row leaves the list, or when it left; nothing for any other row. */
export function LeavesLine({ row, today }) {
  const day = leavesOn(row);
  if (!day) return null;
  return (
    <p className="mb-0 text-xs text-muted-foreground" data-testid="leaves-line">
      {hasLeft(row, today)
        ? `Taken off your list on ${formatDay(day)}. Change its status to put it back.`
        : `Comes off your list on ${formatDay(day)}. Change its status to keep it.`}
    </p>
  );
}

/** @param {{ count: number, left: boolean, children: React.ReactNode }} props `left` lists the ones already taken off. */
export default function ClosedSection({ count, left, children }) {
  if (count === 0) return null;
  const title = left ? 'Taken off your list' : 'Declined and not going';
  return (
    <section className="space-y-2">
      <InfoHeading
        as="h2"
        className="uppercase tracking-wide text-muted-foreground"
        title={title}
        aside={` (${count})`}
      >
        Events you marked Declined or Not going. Each comes off your list {DAYS_KEPT} days after its
        call for speakers closed, or {DAYS_KEPT} days after you last changed it if that is later.
        Nothing is deleted: choose “Taken off after {DAYS_KEPT} days” under Show to see them again.
      </InfoHeading>
      <ul className="space-y-3" aria-label={title}>
        {children}
      </ul>
    </section>
  );
}
