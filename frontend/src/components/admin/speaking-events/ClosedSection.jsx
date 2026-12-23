/**
 * The "Declined and not going" section of Future Events, and the line on each
 * of its rows that says when the row is taken off (the rule is in
 * closedEvents.js), with a trash button that deletes an event the owner added
 * without waiting for that day. The rows are the same ones the main list draws, so a
 * status can be changed back from here.
 */
import React from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SectionHeading as InfoHeading } from '@/components/admin/shared/CardHeading';
import { formatDay } from './applyModel';
import { hasLeft, leavesOn } from './closedEvents';

/** When a closed row leaves the list, or when it left. */
function leavesText(row, today, daysKept) {
  const day = leavesOn(row, daysKept);
  if (!day) return null;
  return hasLeft(row, today, daysKept)
    ? `Taken off your list on ${formatDay(day)}. Change its status to put it back.`
    : `Comes off your list on ${formatDay(day)}. Change its status to keep it.`;
}

/** That day in words, and the trash button when `onDelete` is given. */
export function LeavesLine({ row, today, daysKept, onDelete, busy = false }) {
  const text = leavesText(row, today, daysKept);
  if (!text && !onDelete) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {text && (
        <p className="mb-0 text-xs text-muted-foreground" data-testid="leaves-line">
          {text}
        </p>
      )}
      {onDelete && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onDelete}
          title="Delete for good"
          aria-label={`Delete ${row.title} for good`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}

/** The rule in words, for the number of days the owner picked. */
const ruleText = (daysKept) =>
  daysKept === 0
    ? 'They stay here, because Settings says to keep them.'
    : `Each comes off your list ${daysKept} days after its call for speakers closed, or ${daysKept} days after you last changed it if that is later. It is then listed under Off your list on the Settings tab, where you can put it back or delete it.`;

/** @param {{ count: number, daysKept: number, children: React.ReactNode }} props */
export default function ClosedSection({ count, daysKept, children }) {
  if (count === 0) return null;
  const title = 'Declined and not going';
  return (
    <section className="space-y-2">
      <InfoHeading
        as="h2"
        className="uppercase tracking-wide text-muted-foreground"
        title={title}
        aside={` (${count})`}
      >
        Events you marked Declined or Not going. {ruleText(daysKept)}
      </InfoHeading>
      <ul className="space-y-3" aria-label={title}>
        {children}
      </ul>
    </section>
  );
}
