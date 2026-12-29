/**
 * The three views over one grouped item map (ADR 0033 Amplify slice), drawn
 * to the calendar design the owner approved on 2026-12-28.
 *
 *   MonthGrid  a row per week, up to six. A thing over several days is one
 *              bar across them. On a phone each day is its number and up to
 *              three marks, and the picked day's list is under the month.
 *   WeekView   seven columns with their hours; what has no hours is on the
 *              line above. On a phone, one day at a time.
 *   AgendaView the next thirty days as a list, days with nothing omitted
 *
 * Every day cell is a region a drag can land on; the handler decides whether
 * the drop is allowed (past days are refused) and what to do with it. Quick
 * create is the cell's Add button — a real button, so it is the same for a
 * mouse and a keyboard — rather than a double-click nothing announces.
 *
 * The Month and Week views are tables to a screen reader: every cell sits
 * inside a row, so it can say which week a day is in (#2041). They are tables
 * and not ARIA grids: a grid promises arrow-key movement between cells, which
 * these do not have; each cell's buttons are reached with Tab.
 */
import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { lookOf } from '@/lib/calendarLook';
import { cn } from '@/lib/utils';
import {
  DRAG_TYPE,
  addDays,
  dayKeyOf,
  formatTime,
  isPastDay,
  kindMeta,
  monthGridDays,
  weekDays,
} from './calendarModel';
import { hourOf, hourRange, isTimed, placeByHour, weekLanes } from './calendarLayout';
import CalendarItemChip, { ItemMarks, chipLook, colorEdge, itemName } from './CalendarItemChip';
import { usePhone } from './useNarrow';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_MAX_ITEMS = 3;

const LONG_DAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});
const SHORT_DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });
const countWords = (count) => `${count} ${count === 1 ? 'item' : 'items'}`;
const sameDay = (a, b) => dayKeyOf(a) === dayKeyOf(b);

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

/** The day's own number, filled when it is today. */
const DayNumber = ({ day, today }) => (
  <span className="cal-number" data-today={sameDay(day, today) ? '' : undefined}>
    {day.getDate()}
  </span>
);

function AddButton({ day, today, onAdd }) {
  if (!onAdd || isPastDay(day, today)) return null;
  return (
    <button
      type="button"
      onClick={() => onAdd(day)}
      aria-label={`Schedule something on ${LONG_DAY.format(day)}`}
      title="Schedule content on this day"
      className="rounded-md p-0.5 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/** The bars that cross a day, each on its row, and a gap where the row is free. */
function Lanes({ lanes, chip }) {
  return lanes.map((lane, row) => (
    <div
      key={lane ? lane.item.id : `free-${row}`}
      className="cal-lane"
      data-from={lane?.before ? 'before' : undefined}
      data-to={lane?.after ? 'after' : undefined}
    >
      {lane && chip(lane.item, lane.named)}
    </div>
  ));
}

/** Draws one item the same way in every cell of a view. */
function chipMaker({ conflicts, selectedId, onSelect }) {
  const chip = (item, named = true) => (
    <CalendarItemChip
      key={item.id}
      item={item}
      named={named}
      conflict={conflicts.has(item.id)}
      selected={selectedId === undefined ? undefined : selectedId === item.id}
      onSelect={onSelect}
    />
  );
  return chip;
}

function MonthDay({ slot, inMonth, today, chip, onAdd, onDrop, onMore }) {
  const { day, lanes, single } = slot;
  const bars = lanes.slice(0, MONTH_MAX_ITEMS);
  const shown = single.slice(0, Math.max(0, MONTH_MAX_ITEMS - bars.filter(Boolean).length));
  const count = lanes.filter(Boolean).length + single.length;
  const hidden = count - bars.filter(Boolean).length - shown.length;
  return (
    <div
      role="cell"
      data-outside-month={inMonth ? undefined : ''}
      aria-label={`${SHORT_DAY.format(day)}: ${countWords(count)}`}
      {...dropProps(day, onDrop)}
      className="cal-day group"
    >
      <div className="flex items-center justify-between pb-1">
        <DayNumber day={day} today={today} />
        <AddButton day={day} today={today} onAdd={onAdd} />
      </div>
      <div className="space-y-1">
        <Lanes lanes={bars} chip={chip} />
        {shown.map((item) => chip(item))}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => onMore?.(day)}
            className="px-2 text-sm text-muted-foreground underline"
          >
            {hidden} more
          </button>
        )}
      </div>
    </div>
  );
}

/** A phone's day: its number and up to three marks, pressed to list it. */
function TapDay({ day, items, inMonth, today, picked, onPick }) {
  return (
    <div role="cell" data-outside-month={inMonth ? undefined : ''} className="cal-day">
      <button
        type="button"
        className="cal-tap"
        aria-pressed={picked}
        aria-label={`${LONG_DAY.format(day)}, ${countWords(items.length)}`}
        onClick={() => onPick(day)}
      >
        <DayNumber day={day} today={today} />
        <span className="cal-dots" aria-hidden="true">
          {items.slice(0, 3).map((item) => (
            <i key={item.id} className={`cal-dot ${lookOf(item)}`} />
          ))}
        </span>
      </button>
    </div>
  );
}

/** One item as a line of a list: its mark, its time, its name and what it is. */
export function ItemLine({ item, conflict = false, selected, onSelect, day = null }) {
  const failed = item.status === 'failed';
  const more = [kindMeta(item.kind).label, item.meta?.location || item.meta?.city];
  return (
    <button
      type="button"
      className={cn('cal-line', failed && chipLook(item), colorEdge(item))}
      aria-label={itemName(item, conflict)}
      aria-pressed={selected}
      data-kind={item.kind}
      data-status={item.status}
      onClick={() => onSelect?.(item)}
    >
      <i className={`cal-swatch ${lookOf(item)}`} aria-hidden="true" />
      {!day && (
        <span className="cal-line-time">{item.allDay ? 'All day' : formatTime(item.start)}</span>
      )}
      <span className="min-w-0 flex-1">
        <b className="block break-words font-semibold">{item.title}</b>
        <span className="cal-line-more">{day || more.filter(Boolean).join(', ')}</span>
      </span>
      <ItemMarks item={item} conflict={conflict} />
    </button>
  );
}

/** The day picked on a phone, listed under the month. */
function PickedDay({ day, items, today, conflicts, selectedId, onSelect, onAdd }) {
  return (
    <section className="mt-6 space-y-2" aria-live="polite">
      <h3 className="type-card-title m-0">{LONG_DAY.format(day)}</h3>
      {items.length === 0 && <p className="m-0 text-muted-foreground">Nothing on this day.</p>}
      {items.length > 0 && (
        <div className="rounded-xl border bg-card p-2">
          {items.map((item) => (
            <ItemLine
              key={item.id}
              item={item}
              conflict={conflicts.has(item.id)}
              selected={selectedId === undefined ? undefined : selectedId === item.id}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
      {onAdd && !isPastDay(day, today) && (
        <Button variant="outline" size="sm" onClick={() => onAdd(day)}>
          Schedule something on this day
        </Button>
      )}
    </section>
  );
}

/** The day a phone shows first: today when it is in view, else the first one that has something. */
function firstPick(list, days, today) {
  return (
    list.find((day) => sameDay(day, today)) ||
    list.find((day) => (days.get(dayKeyOf(day)) || []).length > 0) ||
    list[0]
  );
}

/** The day picked on a phone: the reader's own pick while it is in view. */
function usePickedDay(list, days, today) {
  const [picked, setPicked] = useState(null);
  const inView = picked && list.some((day) => sameDay(day, picked));
  return [inView ? picked : firstPick(list, days, today), setPicked];
}

export function MonthGrid(props) {
  const { cursor, days, today, onAdd, onDrop, onMore } = props;
  const phone = usePhone();
  const grid = monthGridDays(cursor);
  const inMonth = (day) => day.getMonth() === cursor.getMonth();
  const [picked, setPicked] = usePickedDay(grid.filter(inMonth), days, today);
  const chip = chipMaker(props);
  return (
    <>
      <div className="cal-sheet" role="table" aria-label="Month">
        <div className="cal-week" role="row">
          {WEEKDAYS.map((name) => (
            <div key={name} role="columnheader" className="cal-dayname">
              {name}
            </div>
          ))}
        </div>
        {inWeeks(grid).map((week) => (
          <div key={dayKeyOf(week[0])} className="cal-week" role="row">
            {phone
              ? week.map((day) => (
                  <TapDay
                    key={dayKeyOf(day)}
                    day={day}
                    items={days.get(dayKeyOf(day)) || []}
                    inMonth={inMonth(day)}
                    today={today}
                    picked={sameDay(day, picked)}
                    onPick={setPicked}
                  />
                ))
              : weekLanes(week, days).map((slot) => (
                  <MonthDay
                    key={slot.key}
                    slot={slot}
                    inMonth={inMonth(slot.day)}
                    today={today}
                    chip={chip}
                    onAdd={onAdd}
                    onDrop={onDrop}
                    onMore={onMore}
                  />
                ))}
          </div>
        ))}
      </div>
      {phone && <PickedDay {...props} day={picked} items={days.get(dayKeyOf(picked)) || []} />}
    </>
  );
}

const hourName = (hour) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;

/** The hours down the side of the week. */
function HourGutter({ first, last }) {
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  return (
    <div className="cal-gutter" aria-hidden="true">
      <div />
      <div className="cal-allday">All day</div>
      <div className="cal-track" style={{ '--rows': hours.length }}>
        {hours.map((hour) => (
          <span key={hour}>{hourName(hour)}</span>
        ))}
      </div>
    </div>
  );
}

function WeekDay({ slot, first, last, today, chip, onAdd, onDrop }) {
  const { day, lanes, single } = slot;
  const now = hourOf(today);
  const count = lanes.filter(Boolean).length + single.length;
  return (
    <div
      role="cell"
      aria-label={`${LONG_DAY.format(day)}: ${countWords(count)}`}
      {...dropProps(day, onDrop)}
      className="cal-col group"
    >
      <div className="cal-col-head">
        {WEEKDAYS[day.getDay()]}
        <DayNumber day={day} today={today} />
        <AddButton day={day} today={today} onAdd={onAdd} />
      </div>
      <div className="cal-allday">
        <Lanes lanes={lanes} chip={chip} />
        {single.filter((item) => !isTimed(item)).map((item) => chip(item))}
      </div>
      <div className="cal-track" style={{ '--rows': last - first }}>
        {placeByHour(single).map(({ item, from, to, lane, lanes: across }) => (
          <div
            key={item.id}
            className="cal-block"
            style={{
              '--at': from - first,
              '--long': to - from,
              '--lane': lane,
              '--lanes': across,
            }}
          >
            {chip(item)}
          </div>
        ))}
        {sameDay(day, today) && now >= first && now <= last && (
          <div className="cal-now" style={{ '--at': now - first }} />
        )}
      </div>
    </div>
  );
}

/** A phone's week: seven days to pick from, over the one shown. */
function DayPicker({ week, days, today, picked, onPick }) {
  return (
    <div role="group" aria-label="Day" className="cal-week">
      {week.map((day) => (
        <button
          key={dayKeyOf(day)}
          type="button"
          className="cal-tap"
          aria-pressed={sameDay(day, picked)}
          aria-label={`${LONG_DAY.format(day)}, ${countWords((days.get(dayKeyOf(day)) || []).length)}`}
          onClick={() => onPick(day)}
        >
          <span className="text-sm text-muted-foreground">{WEEKDAYS[day.getDay()]}</span>
          <DayNumber day={day} today={today} />
        </button>
      ))}
    </div>
  );
}

export function WeekView(props) {
  const { cursor, days, today, onAdd, onDrop } = props;
  const phone = usePhone();
  const week = weekDays(cursor);
  const [picked, setPicked] = usePickedDay(week, days, today);
  const shown = phone ? [picked] : week;
  const slots = weekLanes(shown, days);
  const { first, last } = hourRange(slots.flatMap((slot) => slot.single));
  const chip = chipMaker(props);
  return (
    <div className="cal-sheet">
      {phone && (
        <DayPicker week={week} days={days} today={today} picked={picked} onPick={setPicked} />
      )}
      <div role="table" aria-label="Week" className="cal-hours" style={{ '--days': shown.length }}>
        <div role="row">
          <HourGutter first={first} last={last} />
          {slots.map((slot) => (
            <WeekDay
              key={slot.key}
              slot={slot}
              first={first}
              last={last}
              today={today}
              chip={chip}
              onAdd={onAdd}
              onDrop={onDrop}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function AgendaView({ cursor, days, conflicts, today, selectedId, onSelect }) {
  const list = [];
  for (let i = 0; i < 30; i += 1) {
    const day = addDays(cursor, i);
    const items = days.get(dayKeyOf(day)) || [];
    if (items.length) list.push({ day, items });
  }
  if (list.length === 0) return null;
  return (
    <ol className="cal-sheet m-0 list-none p-0" aria-label="List">
      {list.map(({ day, items }) => (
        <li key={dayKeyOf(day)} className="cal-listday">
          <p
            className="cal-tile m-0"
            data-today={today && sameDay(day, today) ? '' : undefined}
            aria-label={LONG_DAY.format(day)}
            role="img"
          >
            {WEEKDAYS[day.getDay()]}
            <b>{day.getDate()}</b>
          </p>
          {/* `min-w-0`: a grid column is otherwise as wide as its longest
              title, which pushed the list 645px past a phone's edge (#1951). */}
          <div className="min-w-0 space-y-1">
            {items.map((item) => (
              <ItemLine
                key={item.id}
                item={item}
                conflict={conflicts.has(item.id)}
                selected={selectedId === undefined ? undefined : selectedId === item.id}
                onSelect={onSelect}
              />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
