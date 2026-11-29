/**
 * KpiCard: one figure with a ring that shows it as a share of a whole.
 *
 *   ( ◔ )  To Review
 *          3 / 21
 *
 * A row of these is the strip at the top of a Page. Every card is the same
 * height: the label and the figure each own one line and are cut, with the
 * whole text in `title`, before they would wrap. The parent sizes the grid
 * (`auto-rows-fr`); the card fills its cell.
 *
 * The ring is decoration (`aria-hidden`): the card's name says the same
 * thing in words, so nothing is carried by the drawing alone. It is grey on
 * grey, the page's ink over its muted fill, with no colour of its own.
 * Figures are in the monospace face so digits line up from card to card.
 */
import React from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

const SIZE = 44;
const STROKE = 5;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** `value / total` as a share from 0 to 1; 0 when there is no whole to share. */
export function share(value, total) {
  const whole = Number(total);
  const part = Number(value);
  if (!Number.isFinite(whole) || !Number.isFinite(part) || whole <= 0) return 0;
  return Math.min(1, Math.max(0, part / whole));
}

/** The ring: a muted track and an ink arc for the share, starting at twelve o'clock. */
export function KpiRing({ fraction }) {
  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
      data-testid="kpi-ring"
      data-fraction={fraction.toFixed(2)}
      className="shrink-0 -rotate-90"
    >
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
        className="stroke-muted"
      />
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
        className="stroke-foreground"
      />
    </svg>
  );
}

/**
 * @param {{
 *   label: string,
 *   value: number,
 *   total: number,
 *   unit?: string,
 *   to?: string | null,
 *   className?: string,
 * }} props `to` makes the card a link; without it the card is plain text
 *   (a Page the signed-in role cannot open is not offered as a link).
 */
export default function KpiCard({ label, value, total, unit = 'pieces', to = null, className }) {
  const name = `${label}: ${value} of ${total} ${unit}`;
  const body = (
    <>
      <KpiRing fraction={share(value, total)} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs font-medium text-muted-foreground" title={label}>
          {label}
        </span>
        <span className="truncate font-mono text-xl font-semibold leading-7 text-foreground">
          {value}
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">/ {total}</span>
        </span>
      </span>
    </>
  );
  const box = cn(
    'flex h-full min-w-0 items-center gap-4 rounded-xl border border-border bg-card p-4',
    className
  );
  if (!to) {
    return (
      <div role="group" aria-label={name} data-testid="kpi-card" className={box}>
        {body}
      </div>
    );
  }
  return (
    <Link
      to={to}
      aria-label={name}
      data-testid="kpi-card"
      className={cn(
        box,
        'transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none'
      )}
    >
      {body}
    </Link>
  );
}
