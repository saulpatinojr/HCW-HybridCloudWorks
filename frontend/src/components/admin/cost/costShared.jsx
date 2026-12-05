/**
 * The small pieces every Cost tab draws: a dollar figure, a date in the
 * viewer's own format with the ISO date behind it, a budget bar that says its
 * percentage in words as well as colour, a labelled figure, and the card frame.
 *
 * Colour is never the only signal (ADR 0033 §2): every bar prints its
 * percentage, and every tone has a word beside it where it matters.
 */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { budgetTone, fmtUsd } from '@/lib/cost';
import { toneClasses } from '@/lib/status';

/**
 * The bar colour for a budget tone (lib/cost budgetTone): good until three
 * quarters is spent, then a warning, then bad. Grey means one thing only:
 * there is no budget to measure against. The percentage is printed beside
 * every bar.
 */
export const BAR_CLASS = Object.freeze({
  ok: toneClasses('ok').dot,
  warn: toneClasses('warn').dot,
  bad: toneClasses('bad').dot,
  muted: toneClasses('neutral').dot,
});

/** The text colour for a tone, for a figure that stands beside a bar. */
export const TEXT_CLASS = Object.freeze({
  ok: toneClasses('ok').text,
  warn: toneClasses('warn').text,
  bad: toneClasses('bad').text,
  muted: toneClasses('neutral').text,
});

/**
 * A dollar figure that stands alone (a tile, a table cell), in the monospace
 * face so columns of them line up. An amount inside a sentence is written
 * with `fmtUsd` and keeps the sentence's own typeface.
 */
export function Money({ value, className = '' }) {
  return <span className={`font-mono tabular-nums ${className}`}>{fmtUsd(value)}</span>;
}

/**
 * A `YYYY-MM-DD` (or ISO instant) in the viewer's own date format, with the
 * exact value in `title` for anyone who needs the ISO form. All-day dates are
 * shown on the day they name whatever the time zone.
 */
export function DateText({ value, withTime = false, fallback = '—' }) {
  if (!value) return <span>{fallback}</span>;
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(value));
  const date = new Date(dayOnly ? `${value}T00:00:00.000Z` : value);
  if (Number.isNaN(date.getTime())) return <span>{String(value)}</span>;
  const text = new Intl.DateTimeFormat(undefined, {
    ...(dayOnly ? { timeZone: 'UTC' } : {}),
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(withTime && !dayOnly ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(date);
  return (
    <time dateTime={String(value)} title={String(value)}>
      {text}
    </time>
  );
}

/**
 * How far through a budget something is. The filled part is the percentage
 * used; a thin marker shows where the forecast lands; both are printed as
 * words under the bar, so the colour is never the only way to read it.
 *
 * @param {{ percent: number|null, forecastPercent?: number|null, label: string }} props
 */
export function BudgetBar({ percent, forecastPercent = null, label }) {
  const tone = budgetTone(percent);
  const used = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const forecast = Number.isFinite(forecastPercent)
    ? Math.max(0, Math.min(100, forecastPercent))
    : null;
  const words = Number.isFinite(percent)
    ? `${percent}% used${Number.isFinite(forecastPercent) ? `, ${forecastPercent}% forecast` : ''}`
    : 'no budget to compare with';
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Number.isFinite(percent) ? Math.round(percent) : undefined}
        aria-valuetext={words}
        className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full rounded-full ${BAR_CLASS[tone]}`} style={{ width: `${used}%` }} />
        {forecast !== null ? (
          <div
            aria-hidden="true"
            title={`Forecast: ${forecastPercent}% of the budget`}
            className="absolute top-0 h-full w-0.5 bg-foreground/70"
            style={{ left: `calc(${forecast}% - 1px)` }}
          />
        ) : null}
      </div>
      <p className={`text-xs ${TEXT_CLASS[tone]}`}>{words}</p>
    </div>
  );
}

/** One labelled figure in a row of them: the word small above, the value below. */
export function Figure({ label, value, note = null, className = '' }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">{value}</dd>
      {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}

/** A row of figures, as a description list so each label names its value. */
export function Figures({ children, className = '' }) {
  return <dl className={`grid grid-cols-2 gap-4 sm:grid-cols-4 ${className}`}>{children}</dl>;
}

/**
 * The card every tab section sits in: a short title, the content, and the
 * sentence that explains it one press away, behind the question mark beside
 * the title (`info`, #1951). `description` is for a figure or a state that
 * belongs on the card itself ("2 items, $21.54 a month."), never for an
 * explanation. `about` names the question mark when the title is not plain
 * text.
 */
export function SectionCard({
  title,
  about,
  info = null,
  description = null,
  action = null,
  children,
  className = '',
}) {
  return (
    <Card className={className}>
      <CardHeading
        title={title}
        about={about}
        actions={action}
        className="pb-3"
        titleClassName="text-base"
      >
        {info}
      </CardHeading>
      <CardContent className="space-y-3">
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        {children}
      </CardContent>
    </Card>
  );
}

/** The table styling every list on the page shares. */
export const TABLE_CLASS = 'w-full text-xs';
export const TH_CLASS = 'pb-1 font-medium text-muted-foreground';
export const TD_CLASS = 'py-1.5 border-b border-border/60';

/** The thousands-separated count of something. */
export const fmtCount = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '—');
