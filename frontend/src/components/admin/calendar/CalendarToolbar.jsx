/**
 * The Calendar's controls: the page of time it shows, the view, and what is
 * on it. The coloured buttons are the legend and the filter in one: each
 * switches one group of things off and on. The finer choices (one kind,
 * status, channel) are under More filters, closed until they are wanted.
 */
import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Check, ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { LOOK_GROUPS, groupOfKind } from '@/lib/calendarLook';
import { KINDS, VIEWS, itemStatus, kindMeta, rangeLabel, statusOptions } from './calendarModel';

// A kind picked under More filters: a solid dark edge and a tick. One not
// picked while another is: a dashed, unfilled chip. Neither is faded.
export const KIND_PLAIN = 'border-border bg-muted text-foreground';
export const KIND_CHOSEN = 'border-muted-foreground bg-muted text-foreground';
export const KIND_OFF = 'border-dashed border-border text-muted-foreground';

/** The look of one kind's chip: chosen, hidden, or plain when nothing is chosen. */
export function kindFilterLook(kind, chosen) {
  if (chosen.includes(kind)) return KIND_CHOSEN;
  return chosen.length === 0 ? KIND_PLAIN : KIND_OFF;
}

const VIEW_LABELS = { month: 'Month', week: 'Week', agenda: 'List' };

/** `list` with `value` taken out when it is in, and put in when it is not. */
const toggled = (list, value) =>
  list.includes(value) ? list.filter((one) => one !== value) : [...list, value];

function Steps({ view, onStep, onToday }) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="secondary"
        size="icon"
        onClick={() => onStep(-1)}
        aria-label={`Previous ${VIEW_LABELS[view].toLowerCase()}`}
      >
        <ChevronLeft className="h-6 w-6" aria-hidden="true" />
      </Button>
      <Button variant="secondary" onClick={onToday}>
        Today
      </Button>
      <Button
        variant="secondary"
        size="icon"
        onClick={() => onStep(1)}
        aria-label={`Next ${VIEW_LABELS[view].toLowerCase()}`}
      >
        <ChevronRight className="h-6 w-6" aria-hidden="true" />
      </Button>
    </div>
  );
}

function ViewSwitch({ view, onView }) {
  return (
    <div role="group" aria-label="View" className="flex rounded-btn bg-muted p-1">
      {VIEWS.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onView(id)}
          aria-pressed={view === id}
          className={`min-h-10 rounded-btn px-4 font-medium ${
            view === id
              ? 'bg-card font-semibold text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {VIEW_LABELS[id]}
        </button>
      ))}
    </div>
  );
}

function GroupFilters({ kinds, hidden, onHidden }) {
  const groups = LOOK_GROUPS.filter(({ id }) => kinds.some((kind) => groupOfKind(kind) === id));
  return (
    <div role="group" aria-label="Show" className="contents">
      {groups.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={!hidden.includes(id)}
          onClick={() => onHidden(toggled(hidden, id))}
          className="cal-filter"
        >
          <i className={`cal-square cal-k-${id}`} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

function KindFilters({ kinds, chosen, onKinds }) {
  return (
    <div role="group" aria-label="Kinds" className="flex flex-wrap gap-2">
      {kinds.map((kind) => {
        const { label, Icon } = kindMeta(kind);
        const on = chosen.includes(kind);
        return (
          <button
            key={kind}
            type="button"
            onClick={() => onKinds(toggled(chosen, kind))}
            aria-pressed={on}
            className={`inline-flex min-h-8 items-center gap-1 rounded-btn border px-3 text-sm ${kindFilterLook(kind, chosen)}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
            {on && <Check className="h-4 w-4" data-mark="chosen" aria-hidden="true" />}
          </button>
        );
      })}
      {chosen.length > 0 && (
        <button
          type="button"
          className="text-sm text-muted-foreground underline"
          onClick={() => onKinds([])}
        >
          All kinds
        </button>
      )}
    </div>
  );
}

function Choice({ label, value, options, onChange }) {
  return (
    <label className="block min-w-48 space-y-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="site-field"
      >
        <option value="">Any</option>
        {options.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function MoreFilters({ id, kinds, showKinds, filters, channels, pending, onFilters, onRefresh }) {
  const change = (part) => onFilters({ ...filters, ...part });
  return (
    <div id={id} className="space-y-4 rounded-xl border bg-card p-4">
      {showKinds && (
        <div className="space-y-2">
          <p className="m-0 text-sm text-muted-foreground">Only these kinds</p>
          <KindFilters
            kinds={kinds}
            chosen={filters.kinds}
            onKinds={(next) => change({ kinds: next })}
          />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <Choice
          label="Status"
          value={filters.status}
          onChange={(status) => change({ status })}
          options={statusOptions(kinds).map((status) => ({
            id: status,
            name: itemStatus({ status }).label,
          }))}
        />
        <Choice
          label="Channel"
          value={filters.channel}
          onChange={(channel) => change({ channel })}
          options={channels.map((channel) => ({ id: channel, name: channel }))}
        />
        <Button variant="outline" className="gap-2" onClick={onRefresh} disabled={pending}>
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Refresh
        </Button>
      </div>
    </div>
  );
}

/** What each shape means, and the time zone the calendar is drawn in. */
export function ShapeKey({ timeZone }) {
  const shapes = [
    ['busy', 'Solid: your time is taken'],
    ['hold', 'Dashed: held until you hear back'],
    ['flag', 'Flag: a date to remember, the day stays open'],
    ['quiet', 'Quiet: the site does it by itself'],
  ];
  return (
    <ul
      aria-label="What the shapes mean"
      className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0 text-sm text-muted-foreground"
    >
      {shapes.map(([shape, words]) => (
        <li key={shape} className="flex items-center gap-2">
          <i className={`cal-key-mark cal-s-${shape}`} aria-hidden="true" />
          {words}
        </li>
      ))}
      <li title="Every time on this calendar is shown in this time zone">Times in {timeZone}</li>
    </ul>
  );
}

/** How many of the choices under More filters are in use. */
const usedCount = ({ kinds, status, channel }) =>
  (kinds.length > 0 ? 1 : 0) + (status ? 1 : 0) + (channel ? 1 : 0);

export default function CalendarToolbar({
  view,
  cursor,
  filters,
  channels,
  kinds = KINDS,
  pending,
  showKindFilter = true,
  onView,
  onStep,
  onToday,
  onFilters,
  onRefresh,
}) {
  const [more, setMore] = useState(false);
  const moreId = useId();
  const used = usedCount(filters);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <h2 className="type-section-title m-0 min-w-0 flex-1 basis-40" aria-live="polite">
          {rangeLabel(view, cursor)}
        </h2>
        <Steps view={view} onStep={onStep} onToday={onToday} />
        <ViewSwitch view={view} onView={onView} />
      </div>

      <div className="cal-filters">
        {showKindFilter && (
          <GroupFilters
            kinds={kinds}
            hidden={filters.hidden || []}
            onHidden={(hidden) => onFilters({ ...filters, hidden })}
          />
        )}
        <button
          type="button"
          className="cal-filter"
          aria-expanded={more}
          aria-controls={more ? moreId : undefined}
          onClick={() => setMore((open) => !open)}
        >
          More filters{used > 0 && `, ${used} in use`}
        </button>
      </div>

      {more && (
        <MoreFilters
          id={moreId}
          kinds={kinds}
          showKinds={showKindFilter}
          filters={filters}
          channels={channels}
          pending={pending}
          onFilters={onFilters}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
