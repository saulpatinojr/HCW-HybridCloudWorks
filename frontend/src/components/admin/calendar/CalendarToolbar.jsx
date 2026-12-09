/**
 * The Calendar's controls: view, page, today, filters by kind, status and
 * channel, the time zone the grid is drawn in, and Refresh. Kind filters are
 * toggle buttons with the kind's icon, so the legend and the filter are one
 * thing (ADR 0033 Amplify slice).
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Check, ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { KINDS, KIND_CHIP, VIEWS, kindMeta, rangeLabel } from './calendarModel';

// The filter row has three looks, and they differ by more than a shade:
//
//   - no kind chosen (every kind is showing): the plain grey chip;
//   - a chosen kind: a solid dark edge (7.7 to 1 on the light card, 6.9 on
//     the dark one) and a tick;
//   - a kind the filter is hiding: a dashed, unfilled chip with grey text.
//
// A hidden kind used to be the coloured chip at 40% strength, which was too
// faint to read.
export const KIND_CHOSEN = 'border-muted-foreground bg-muted text-foreground';
export const KIND_OFF = 'border-dashed border-border text-muted-foreground';

/** The look of one filter chip: chosen, hidden, or plain when nothing is chosen. */
export function kindFilterLook(kind, chosen) {
  if (chosen.includes(kind)) return KIND_CHOSEN;
  return chosen.length === 0 ? KIND_CHIP : KIND_OFF;
}

const VIEW_LABELS = { month: 'Month', week: 'Week', agenda: 'Agenda' };
/** Every status a Calendar item can carry, the four a talk can show included (#2162). */
const STATUSES = [
  'scheduled',
  'published',
  'sent',
  'failed',
  'deadline',
  'approved',
  'pending',
  'declined',
  'delivered',
];
/** The owner's alerts have statuses of their own, offered where alerts can be shown. */
const ALERT_STATUSES = ['open', 'snoozed', 'done'];

export default function CalendarToolbar({
  view,
  cursor,
  filters,
  channels,
  kinds = KINDS,
  timeZone,
  pending,
  showKindFilter = true,
  onView,
  onStep,
  onToday,
  onFilters,
  onRefresh,
}) {
  const toggleKind = (kind) => {
    const current = new Set(filters.kinds);
    if (current.has(kind)) current.delete(kind);
    else current.add(kind);
    onFilters({ ...filters, kinds: [...current] });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={onToday}>
            Today
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onStep(-1)}
            aria-label={`Previous ${view}`}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onStep(1)}
            aria-label={`Next ${view}`}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <h2 className="ml-2 text-base font-semibold" aria-live="polite">
            {rangeLabel(view, cursor)}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="View"
            className="flex rounded-md border border-border p-0.5"
          >
            {VIEWS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onView(id)}
                aria-pressed={view === id}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  view === id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {VIEW_LABELS[id]}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={onRefresh}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {showKindFilter && (
          <div role="group" aria-label="Kinds" className="flex flex-wrap gap-1">
            {kinds.map((kind) => {
              const meta = kindMeta(kind);
              const { Icon } = meta;
              const chosen = filters.kinds.includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => toggleKind(kind)}
                  aria-pressed={filters.kinds.includes(kind)}
                  title={
                    filters.kinds.includes(kind)
                      ? `Showing only ${meta.label}`
                      : `Show only ${meta.label}`
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${kindFilterLook(kind, filters.kinds)}`}
                >
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  {meta.label}
                  {chosen && <Check className="h-3 w-3" data-mark="chosen" aria-hidden="true" />}
                </button>
              );
            })}
            {filters.kinds.length > 0 && (
              <button
                type="button"
                className="text-muted-foreground underline"
                onClick={() => onFilters({ ...filters, kinds: [] })}
              >
                All kinds
              </button>
            )}
          </div>
        )}
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Status</span>
          <select
            value={filters.status}
            onChange={(event) => onFilters({ ...filters, status: event.target.value })}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
          >
            <option value="">Any</option>
            {(kinds.includes('alert') ? [...STATUSES, ...ALERT_STATUSES] : STATUSES).map(
              (status) => (
                <option key={status} value={status} className="capitalize">
                  {status}
                </option>
              )
            )}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Channel</span>
          <select
            value={filters.channel}
            onChange={(event) => onFilters({ ...filters, channel: event.target.value })}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
          >
            <option value="">Any</option>
            {channels.map((channel) => (
              <option key={channel} value={channel}>
                {channel}
              </option>
            ))}
          </select>
        </label>
        <span
          className="ml-auto text-muted-foreground"
          title="Every time on this calendar is shown in this time zone"
        >
          Times in {timeZone}
        </span>
      </div>
    </div>
  );
}
