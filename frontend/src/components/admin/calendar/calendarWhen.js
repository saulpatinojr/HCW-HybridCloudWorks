/**
 * When a Calendar item is: the window the server is asked for, and an item's
 * day and hours in words. calendarModel.js hands both on. No React.
 */
import { dateOfKey, formatTime, itemDayKeys } from './calendarModel';

/**
 * The window the server is asked for. An all-day item is stored at midnight
 * UTC of its day, which west of Greenwich is before the reader's own midnight,
 * so a window that began at local midnight left out the all-day items of its
 * first day. This one starts and ends at whichever midnight is wider.
 */
export function readWindow({ from, to }) {
  const utcMidnight = (day) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  return {
    from: new Date(Math.min(from.getTime(), utcMidnight(from))),
    to: new Date(Math.max(to.getTime(), utcMidnight(to))),
  };
}

/** An item's day or days, and its hours when it has them, in whole words. */
export function whenWords(item) {
  const day = (key) =>
    new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(
      dateOfKey(key)
    );
  const keys = itemDayKeys(item);
  if (keys.length === 0) return { day: '', hours: '' };
  const days = keys.length > 1 ? `${day(keys[0])} to ${day(keys.at(-1))}` : day(keys[0]);
  if (item.allDay) return { day: days, hours: 'All day' };
  const start = formatTime(item.start);
  return { day: days, hours: item.end ? `${start} to ${formatTime(item.end)}` : start };
}
