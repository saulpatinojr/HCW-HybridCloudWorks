/**
 * attend-events/collector.js — the owner's events to attend as a Calendar
 * source (#2228), so a trip and a talk show side by side on the one admin
 * Calendar and a clash, or two trips stacked back to back, can be seen.
 *
 * Two kinds, as the Speaking source sends a talk and its CFP deadline:
 *  - `attend`: the event itself, on every day from its start to its end, and
 *    each of its trip items (a flight, a hotel night, a dinner) on its day.
 *    Talks are kind `speaking`, so the Calendar labels each "Attending" or
 *    "Speaking" and never mixes them up.
 *  - `attend-deadline`: the event's reminder lines (one line of text and a
 *    date each, stored as `keyDates`: registration closes, the early price
 *    ends, the card is charged) and the last day of each price window.
 *
 * Every item carries the event's colour (`meta.color`, one of
 * lists.js EVENT_COLORS, or null), so the page can draw an event and its
 * reminders in the same colour.
 *
 * A declined event is still shown, marked declined, so the owner can see
 * what was turned down; its trip items and deadlines are left out, because
 * they no longer need anything.
 *
 * Trip items are all-day on their date, with the time they were given in
 * `meta.time`: the time is the trip's local time, and placing it as an
 * instant would move it to the reader's time zone.
 *
 * OWNER ONLY. The Calendar read is an editor route; lib/calendar.js runs
 * this source only for a caller with EVENTS_ROLE (OWNER_ONLY_SOURCES), so
 * an editor, or an agent key, never sees these items. Costs and who pays
 * are never put on an item.
 *
 * BOUNDED. Only events whose span (the first to the last day of anything
 * they hold) overlaps the window are read, with only the fields an item
 * uses, and at most PER_SOURCE_LIMIT of them (store.js, listEventsInWindow).
 *
 * READ-ONLY. The Calendar read never writes.
 */
import { inWindow, item, toInstant } from '../calendar/items.js';
import { storedEventFields, storedTripItem } from './fields.js';
import { listEventsInWindow } from './store.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Where an event opens from the Calendar: its entry on the Events page (`?event=`). */
export const eventHref = (id) => `/admin/events?event=${encodeURIComponent(id)}`;

/** The word the Calendar shows for each trip item type. */
const TRIP_WORDS = Object.freeze({
  flight: 'Flight',
  hotel: 'Hotel',
  dinner: 'Dinner',
  tour: 'Tour',
  other: 'Trip',
});

/** True when an event is on at least one day of the window. */
function eventInWindow(start, end, { from, to }) {
  const first = Date.parse(start.iso);
  const last = end ? Date.parse(end.iso) : first;
  return first < to.getTime() && last + DAY_MS > from.getTime();
}

function eventItem(id, fields, start, end) {
  return item({
    id: `attend:${id}`,
    kind: 'attend',
    title: fields.name,
    start: start.iso,
    end: end && Date.parse(end.iso) > Date.parse(start.iso) ? end.iso : null,
    allDay: true,
    status: fields.status,
    href: eventHref(id),
    sourceId: id,
    sourceCollection: 'admin_config',
    meta: { mode: 'attend', label: 'ATTEND', part: 'event', city: fields.city || null, color: fields.color || null },
  });
}

function tripItem(id, fields, trip, when) {
  return item({
    id: `attend:${id}:trip:${trip.id}`,
    kind: 'attend',
    title: `${TRIP_WORDS[trip.type] || 'Trip'}: ${trip.title} (${fields.name})`,
    start: when.iso,
    allDay: true,
    status: fields.status,
    href: eventHref(id),
    sourceId: id,
    sourceCollection: 'admin_config',
    meta: {
      mode: 'attend',
      label: 'ATTEND',
      part: 'trip',
      tripType: trip.type,
      time: trip.time || null,
      color: fields.color || null,
    },
  });
}

function deadlineItem(id, fields, { key, label, when }) {
  return item({
    id: `attend:${id}:${key}`,
    kind: 'attend-deadline',
    title: `${label}: ${fields.name}`,
    start: when.iso,
    allDay: true,
    status: 'deadline',
    href: eventHref(id),
    sourceId: id,
    sourceCollection: 'admin_config',
    meta: { mode: 'attend', label: 'ATTEND', part: 'deadline', eventStatus: fields.status, color: fields.color || null },
  });
}

/** An event's dated deadlines: each key date, and the last day of each price window. */
function deadlinesOf(fields) {
  const out = [];
  fields.keyDates.forEach((entry, index) => {
    out.push({ key: `date:${index}`, label: entry.label, value: entry.date });
  });
  fields.priceWindows.forEach((entry, index) => {
    if (entry.endsOn) out.push({ key: `price:${index}`, label: `${entry.label} price ends`, value: entry.endsOn });
  });
  return out;
}

/** Every calendar item of one stored event that falls in the window. */
export function itemsOfEvent(doc, window) {
  const fields = storedEventFields(doc);
  const start = toInstant(fields.startDate);
  if (!fields.name || !start) return [];
  const end = toInstant(fields.endDate);
  const out = [];
  if (eventInWindow(start, end, window)) out.push(eventItem(doc.id, fields, start, end));
  if (fields.status === 'declined') return out;
  for (const raw of Array.isArray(doc.tripItems) ? doc.tripItems : []) {
    const trip = storedTripItem(raw);
    const when = trip && toInstant(trip.date);
    if (when && inWindow(when, window.from, window.to)) out.push(tripItem(doc.id, fields, trip, when));
  }
  for (const deadline of deadlinesOf(fields)) {
    const when = toInstant(deadline.value);
    if (when && inWindow(when, window.from, window.to)) {
      out.push(deadlineItem(doc.id, fields, { ...deadline, when }));
    }
  }
  return out;
}

/**
 * The owner's events, their trip items and their deadlines, in the window.
 *
 * @param {{ store: { queryDocs: Function }, from: Date, to: Date }} args
 */
export async function collectAttendEvents({ store, from, to }) {
  const docs = await listEventsInWindow(store, { from, to });
  return docs.flatMap((doc) => itemsOfEvent(doc, { from, to }));
}
