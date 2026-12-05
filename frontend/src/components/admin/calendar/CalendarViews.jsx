/**
 * The three views over one grouped item map (ADR 0033 Amplify slice).
 *
 *   MonthGrid  a row per week, up to six; each day is a drop target and
 *              has an "Add" button — the keyboard route to quick create
 *   WeekView   seven columns of the week's items, timed and all-day
 *   AgendaView the next thirty days as a list, days with nothing omitted
 *
 * Every day cell is a region a drag can land on; the handler decides whether
 * the drop is allowed (past days are refused) and what to do with it. Quick
 * create is the cell's Add button — a real button, so it is the same for a
 * mouse and a keyboard — rather than a double-click nothing announces.
 */
import React from 'react';
import { Plus } from 'lucide-react';
import { DRAG_TYPE, addDays, dayKeyOf, isPastDay, monthGridDays, weekDays } from './calendarModel';
import CalendarItemChip from './CalendarItemChip';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_MAX_CHIPS = 3;

// The Month and Week views are tables to a screen reader: a row of weekday
// names, then one row per week, each cell a day. Every cell sits inside a
// row, so a screen reader can say which week a day is in (#2041). They are
// tables and not ARIA grids: a grid promises arrow-key movement between
// cells, which these do not have; each cell's Add button and chips are
// reached with Tab, as on any page.
const WEEK_ROW = 'grid grid-cols-7 gap-1';

/** Split the month's days (whole weeks, Sunday first) into weeks of seven. */
function inWeeks(dayList) {
  const weeks = [];
  for (let i = 0; i < dayList.length; i += 7) weeks.push(dayList.slice(i, i + 7));
  return weeks;
}

function dropProps(day, onDrop) {
  return {
    onDragOver: (event) => {
      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
      if (isPastDay(day)) {
        event.dataTransfer.dropEffect = 'none';
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    },
    onDrop: (event) => {
      const raw = event.dataTransfer.getData(DRAG_TYPE);
      if (!raw) return;
      event.preventDefault();
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      onDrop(day, payload);
    },
  };
}

// A day that belongs to the month before or after is told apart by its
// muted background and its grey number. The cell is not faded as a whole:
// that would also fade a failed item sitting in it.
function dayNumberLook(day, today, outside) {
  if (dayKeyOf(day) === dayKeyOf(today))
    return 'rounded-full bg-primary px-1.5 text-primary-foreground';
  return outside ? 'text-muted-foreground' : '';
}

function DayHeading({ day, today, onAdd, outside = false }) {
  const past = isPastDay(day, today);
  const label = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(day);
  return (
    <div className="flex items-center justify-between">
      <span className={`text-xs font-medium ${dayNumberLook(day, today, outside)}`}>
        {day.getDate()}
      </span>
      {!past && onAdd && (
        <button
          type="button"
          onClick={() => onAdd(day)}
          aria-label={`Schedule something on ${label}`}
          title="Schedule content on this day"
          className="rounded p-0.5 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function MonthGrid({ cursor, days, conflicts, today, onSelect, onAdd, onDrop, onMore }) {
  const weeks = inWeeks(monthGridDays(cursor));
  return (
    <div className="flex flex-col gap-1" role="table" aria-label="Month">
      <div className={WEEK_ROW} role="row">
        {WEEKDAYS.map((name) => (
          <div
            key={name}
            role="columnheader"
            className="py-1 text-center text-xs font-semibold text-muted-foreground"
          >
            {name}
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={dayKeyOf(week[0])} className={WEEK_ROW} role="row">
          {week.map((day) => (
            <MonthDay
              key={dayKeyOf(day)}
              day={day}
              cursor={cursor}
              days={days}
              conflicts={conflicts}
              today={today}
              onSelect={onSelect}
              onAdd={onAdd}
              onDrop={onDrop}
              onMore={onMore}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function MonthDay({ day, cursor, days, conflicts, today, onSelect, onAdd, onDrop, onMore }) {
  const items = days.get(dayKeyOf(day)) || [];
  const inMonth = day.getMonth() === cursor.getMonth();
  const past = isPastDay(day, today);
  return (
    <div
      role="cell"
      data-outside-month={inMonth ? undefined : ''}
      aria-label={`${new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' }).format(day)}: ${items.length} item(s)`}
      {...dropProps(day, onDrop)}
      className={`group min-h-24 rounded-md border p-1 ${inMonth ? 'bg-background' : 'bg-muted/50'} ${
        past ? 'border-border/60' : 'border-border'
      }`}
    >
      <DayHeading day={day} today={today} onAdd={onAdd} outside={!inMonth} />
      <div className="mt-1 space-y-0.5">
        {items.slice(0, MONTH_MAX_CHIPS).map((item) => (
          <CalendarItemChip
            key={item.id}
            item={item}
            compact
            conflict={conflicts.has(item.id)}
            onSelect={onSelect}
          />
        ))}
        {items.length > MONTH_MAX_CHIPS && (
          <button
            type="button"
            onClick={() => onMore?.(day)}
            className="text-xs text-muted-foreground underline"
          >
            +{items.length - MONTH_MAX_CHIPS} more
          </button>
        )}
      </div>
    </div>
  );
}

export function WeekView({ cursor, days, conflicts, today, onSelect, onAdd, onDrop }) {
  return (
    <div role="table" aria-label="Week">
      <div className={WEEK_ROW} role="row">
        {weekDays(cursor).map((day) => {
          const key = dayKeyOf(day);
          const items = days.get(key) || [];
          return (
            <div
              key={key}
              role="cell"
              {...dropProps(day, onDrop)}
              className="group min-h-[28rem] rounded-md border border-border p-1.5"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                {WEEKDAYS[day.getDay()]}
              </p>
              <DayHeading day={day} today={today} onAdd={onAdd} />
              <div className="mt-2 space-y-1">
                {items.length === 0 && (
                  <p className="text-xs text-muted-foreground">Nothing scheduled</p>
                )}
                {items.map((item) => (
                  <CalendarItemChip
                    key={item.id}
                    item={item}
                    conflict={conflicts.has(item.id)}
                    onSelect={onSelect}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AgendaView({ cursor, days, conflicts, onSelect }) {
  const list = [];
  for (let i = 0; i < 30; i += 1) {
    const day = addDays(cursor, i);
    const items = days.get(dayKeyOf(day)) || [];
    if (items.length) list.push({ day, items });
  }
  if (list.length === 0) return null;
  return (
    <ol className="space-y-3" aria-label="Agenda">
      {list.map(({ day, items }) => (
        <li key={dayKeyOf(day)} className="grid gap-2 sm:grid-cols-[10rem_1fr]">
          <p className="mb-0 text-sm font-medium">
            {new Intl.DateTimeFormat('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            }).format(day)}
          </p>
          {/* `min-w-0`: a grid column is otherwise as wide as its longest
              title, which pushed the agenda 645px past a phone's edge (#1951). */}
          <div className="min-w-0 space-y-1">
            {items.map((item) => (
              <CalendarItemChip
                key={item.id}
                item={item}
                showKind
                conflict={conflicts.has(item.id)}
                onSelect={onSelect}
              />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
