/**
 * Where things stand on the month and the week: which row a thing over
 * several days takes, which hours the week shows, and how things at one hour
 * stand side by side. No React.
 */
import { dayKeyOf, itemDayKeys } from './calendarModel';

/** The week's things over several days, once each, with the days they are on. */
function barsOf(keys, days) {
  const bars = new Map();
  for (const item of keys.flatMap((key) => days.get(key) || [])) {
    const all = itemDayKeys(item);
    if (all.length < 2 || bars.has(item.id)) continue;
    const on = keys.map((key) => all.includes(key));
    bars.set(item.id, { item, first: all[0], last: all.at(-1), on });
  }
  return bars;
}

/** Each bar in the first row that is free on all its days: rows of seven, `null` where free. */
function rowsOf(bars, width) {
  const rows = [];
  for (const bar of bars) {
    let row = rows.find((used) => used.every((taken, i) => !(taken && bar.on[i])));
    if (!row) rows.push((row = new Array(width).fill(null)));
    bar.on.forEach((on, i) => {
      if (on) row[i] = bar;
    });
  }
  return rows;
}

/** A bar as one day draws it. Its name is on its first day, and again where a week starts. */
const laneOn = (bar, key, i) =>
  bar && {
    item: bar.item,
    before: bar.first < key,
    after: bar.last > key,
    named: bar.first === key || i === 0,
  };

/**
 * One week's days, each with its `lanes` (the bars that cross it, `null`
 * where the row is free on this day) and its `single` items. A bar keeps one
 * row all week, so it is drawn straight.
 *
 * @param {Date[]} week
 * @param {Map<string, object[]>} days items by day key
 */
export function weekLanes(week, days) {
  const keys = week.map(dayKeyOf);
  const bars = barsOf(keys, days);
  const rows = rowsOf(bars.values(), keys.length);
  return keys.map((key, i) => ({
    key,
    day: week[i],
    lanes: rows.map((row) => laneOn(row[i], key, i)),
    single: (days.get(key) || []).filter((item) => !bars.has(item.id)),
  }));
}

/** Hours since that day's midnight, on the viewer's clock. */
export function hourOf(iso) {
  const date = new Date(iso);
  return date.getHours() + date.getMinutes() / 60;
}

/** Something drawn at its hours: it has both, and is not on the whole day. */
export const isTimed = (item) => !item.allDay && Boolean(item.end);

/** An item's start and end hour on its day; one that ends the next day stops at midnight. */
function hoursOf(item) {
  const from = hourOf(item.start);
  const to = from + (Date.parse(item.end) - Date.parse(item.start)) / 3_600_000;
  return { from, to: Math.min(24, Math.max(from, to)) };
}

/** The first and last hour a week shows: 7 AM to 8 PM, and wider when something is outside it. */
export function hourRange(items) {
  let first = 7;
  let last = 20;
  for (const item of items.filter(isTimed)) {
    const { from, to } = hoursOf(item);
    first = Math.min(first, Math.floor(from));
    last = Math.max(last, Math.ceil(to));
  }
  return { first, last };
}

/** A day's timed items with where each stands: things that overlap share the width. */
export function placeByHour(items) {
  const placed = items
    .filter(isTimed)
    .map((item) => ({ item, ...hoursOf(item), lane: 0, lanes: 1 }))
    .sort((a, b) => a.from - b.from || b.to - a.to);
  let group = [];
  let until = -1;
  const close = () => {
    const lanes = Math.max(0, ...group.map((one) => one.lane)) + 1;
    for (const one of group) one.lanes = lanes;
  };
  for (const one of placed) {
    if (one.from >= until) {
      close();
      group = [];
    }
    const taken = new Set(group.filter((other) => other.to > one.from).map((other) => other.lane));
    while (taken.has(one.lane)) one.lane += 1;
    group.push(one);
    until = Math.max(until, one.to);
  }
  close();
  return placed;
}
