/**
 * The Events page's rules (#2228): events the owner means to attend, with
 * their trip, costs and who pays. The server half is
 * functions/src/lib/attend-events/ (fields.js checks every value again, and
 * lists.js holds the fixed lists this copy is tested against, in
 * functions/src/lib/attend-events/lists-mirror.test.js, which is why this
 * file imports nothing). This file only
 * shapes the form, the request and what the page shows.
 *
 * Every choice is a generic word. The real people, companies and amounts are
 * the owner's own, entered on the page; none is written here.
 */

export const EVENTS_ROUTE = 'cms/attend-events';
export const eventRoute = (id) => `${EVENTS_ROUTE}/${encodeURIComponent(id)}`;
export const tripRoute = (id) => `${eventRoute(id)}/trip-items`;
export const tripItemRoute = (id, itemId) => `${tripRoute(id)}/${encodeURIComponent(itemId)}`;
/** Make (or find) an event's talk on Speaking. */
export const makeTalkRoute = (id) => `${eventRoute(id)}/talk`;
/** The events that list a talk (GET), or make (or find) the event for it (POST). */
export const forTalkRoute = (talkId) => `${EVENTS_ROUTE}/for-talk/${encodeURIComponent(talkId)}`;

/** The lowest role that may open the page (functions/src/lib/attend-events/lists.js EVENTS_ROLE). */
export const EVENTS_MIN_ROLE = 'super_admin';

export const EVENT_STATUSES = Object.freeze([
  'interested',
  'submitted',
  'accepted',
  'registered',
  'attending',
  'attended',
  'declined',
]);
export const EVENT_COLORS = Object.freeze([
  'blue',
  'green',
  'amber',
  'red',
  'purple',
  'teal',
  'pink',
  'gray',
]);
export const TRIP_TYPES = Object.freeze(['flight', 'hotel', 'dinner', 'tour', 'other']);
export const PAYERS = Object.freeze(['undecided', 'employer', 'self', 'business', 'organizer']);
export const APPROVAL_STATUSES = Object.freeze(['not_asked', 'asked', 'approved', 'declined']);
export const COST_LINES = Object.freeze(['registration', 'travel', 'hotel']);

export const STATUS_LABELS = Object.freeze({
  interested: 'Considering',
  submitted: 'Talk submitted',
  accepted: 'Talk accepted',
  registered: 'Registered',
  attending: 'Going',
  attended: 'Went',
  declined: 'Not going',
});

export const COLOR_LABELS = Object.freeze({
  blue: 'Blue',
  green: 'Green',
  amber: 'Amber',
  red: 'Red',
  purple: 'Purple',
  teal: 'Teal',
  pink: 'Pink',
  gray: 'Gray',
});

/**
 * Each colour's look: a solid swatch (a dot or a coloured edge). Written out
 * in full so the style sheet keeps every class. The colour is never the only
 * sign of which event an entry belongs to: the entry also names the event.
 */
export const COLOR_SWATCH = Object.freeze({
  blue: 'bg-blue-500',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-red-500',
  purple: 'bg-violet-500',
  teal: 'bg-teal-500',
  pink: 'bg-pink-500',
  gray: 'bg-slate-500',
});
export const COLOR_EDGE = Object.freeze({
  blue: 'border-l-4 border-l-blue-500',
  green: 'border-l-4 border-l-emerald-500',
  amber: 'border-l-4 border-l-amber-500',
  red: 'border-l-4 border-l-red-500',
  purple: 'border-l-4 border-l-violet-500',
  teal: 'border-l-4 border-l-teal-500',
  pink: 'border-l-4 border-l-pink-500',
  gray: 'border-l-4 border-l-slate-500',
});

/** Ready-made wording for a reminder line; the owner can type anything. */
export const REMINDER_SUGGESTIONS = Object.freeze([
  'Call for papers closes',
  'Decision expected',
  'Early-bird price ends',
  'Price goes up',
  'Registration closes',
  'Card is charged',
  'Hotel rate ends',
]);

/** The most reminder lines, talks and sessions per talk an event holds (fields.js LIMITS). */
export const MAX_REMINDERS = 30;
export const MAX_TALKS = 20;
export const MAX_SESSIONS_PER_TALK = 20;

export const PAYER_LABELS = Object.freeze({
  undecided: 'Not decided yet',
  employer: 'My employer',
  self: 'Me personally',
  business: 'My business',
  organizer: 'Organizer or sponsor',
});

export const APPROVAL_LABELS = Object.freeze({
  not_asked: 'Not asked yet',
  asked: 'Asked, waiting for an answer',
  approved: 'Approved',
  declined: 'Declined',
});

export const TRIP_LABELS = Object.freeze({
  flight: 'Flight',
  hotel: 'Hotel',
  dinner: 'Dinner',
  tour: 'Tour',
  other: 'Other',
});

export const COST_LINE_LABELS = Object.freeze({
  registration: 'Registration',
  travel: 'Travel',
  hotel: 'Hotel',
});

export const PRIVATE_BANNER =
  'Private. Only you can see this page. Nothing here is shown on the public site, and nothing here books, registers or pays for anything.';

/**
 * The link parameter that opens one event on this page (the Calendar's items
 * link with it): LINK_PARAMS.event in lib/itemLinks.js, held equal by
 * eventsModel.test.js. Written out because this file imports nothing, so the
 * server's mirror test can read it.
 */
export const EVENT_PARAM = 'event';

const amountText = (value) =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** An empty form for a new event. Amounts are kept as text while typed. */
export function emptyForm() {
  return {
    name: '',
    startDate: '',
    endDate: '',
    city: '',
    venue: '',
    venueAddress: '',
    websiteUrl: '',
    registrationUrl: '',
    sponsor: '',
    locationCoords: '',
    color: '',
    status: 'interested',
    notes: '',
    keyDates: [],
    currency: '',
    priceWindows: [],
    costs: Object.fromEntries(
      COST_LINES.map((line) => [line, { estimate: '', actual: '', payer: '' }])
    ),
    payer: 'undecided',
    approval: 'not_asked',
    reimbursementNotes: '',
    talks: [],
    needsDetails: false,
    // A choice of the new-event form only ("I am speaking at this event"): never sent as a field.
    makeTalk: false,
  };
}

/** A saved event as the form edits it. */
export function formFromEvent(event) {
  const blank = emptyForm();
  if (!event) return blank;
  return {
    ...blank,
    ...Object.fromEntries(
      Object.keys(blank)
        .filter((key) => typeof event[key] === 'string')
        .map((key) => [key, event[key]])
    ),
    keyDates: (event.keyDates || []).map((entry) => ({ label: entry.label, date: entry.date })),
    talks: (event.talks || []).map((talk) => ({
      id: talk.id,
      sessionIds: [...(talk.sessionIds || [])],
      needsDetails: talk.needsDetails === true,
    })),
    needsDetails: event.needsDetails === true,
    priceWindows: (event.priceWindows || []).map((entry) => ({
      label: entry.label,
      amount: amountText(entry.amount),
      endsOn: entry.endsOn || '',
    })),
    costs: Object.fromEntries(
      COST_LINES.map((line) => {
        const cost = event.costs?.[line] || {};
        return [
          line,
          {
            estimate: amountText(cost.estimate),
            actual: amountText(cost.actual),
            payer: cost.payer || '',
          },
        ];
      })
    ),
  };
}

/** A typed amount as the API takes it: null when empty, a number otherwise (the server refuses a bad one). */
export function amountOf(text) {
  const trimmed = String(text ?? '')
    .trim()
    .replace(/,/g, '');
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : trimmed;
}

/** The form as the request's `fields`. Empty key-date and price rows are left out. */
export function payloadFromForm(form) {
  return {
    name: form.name.trim(),
    startDate: form.startDate,
    endDate: form.endDate,
    city: form.city.trim(),
    venue: form.venue.trim(),
    venueAddress: form.venueAddress.trim(),
    websiteUrl: form.websiteUrl.trim(),
    registrationUrl: form.registrationUrl.trim(),
    sponsor: form.sponsor.trim(),
    locationCoords: form.locationCoords.trim(),
    color: form.color,
    status: form.status,
    notes: form.notes,
    keyDates: form.keyDates
      .filter((entry) => entry.label.trim() || entry.date)
      .map((entry) => ({ label: entry.label.trim(), date: entry.date })),
    currency: form.currency.trim(),
    priceWindows: form.priceWindows
      .filter((entry) => entry.label.trim() || String(entry.amount).trim() || entry.endsOn)
      .map((entry) => ({
        label: entry.label.trim(),
        amount: amountOf(entry.amount),
        endsOn: entry.endsOn,
      })),
    costs: Object.fromEntries(
      COST_LINES.map((line) => {
        const cost = form.costs[line];
        return [
          line,
          { estimate: amountOf(cost.estimate), actual: amountOf(cost.actual), payer: cost.payer },
        ];
      })
    ),
    payer: form.payer,
    approval: form.approval,
    reimbursementNotes: form.reimbursementNotes,
    talks: form.talks.map((talk) => ({
      id: talk.id,
      sessionIds: talk.sessionIds,
      needsDetails: talk.needsDetails,
    })),
    needsDetails: form.needsDetails,
  };
}

/** An event's whole `fields` as the API takes them, with `patch` laid over (for a one-button change). */
export const fieldsWith = (event, patch) => ({
  ...payloadFromForm(formFromEvent(event)),
  ...patch,
});

/** "lat, lng" text as two numbers, or null when it is not a map position. */
export function coordsOf(text) {
  const match = /^\s*(-?\d{1,3}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)\s*$/.exec(
    String(text || '')
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** A link that opens the map position on OpenStreetMap, or '' when there is none. */
export function mapLink(text) {
  const point = coordsOf(text);
  if (!point) return '';
  return `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=15/${point.lat}/${point.lng}`;
}

/** Where a talk opens on Speaking (LINK_PARAMS.talk in lib/itemLinks.js). */
export const talkHref = (talkId) => `/admin/speaking?talk=${encodeURIComponent(talkId)}`;
/** Where a session opens in the Session Catalog. */
export const sessionHref = (sessionId) =>
  `/admin/session-catalog?session=${encodeURIComponent(sessionId)}`;
/** Where an event opens on this page. */
export const eventHref = (eventId) => `/admin/events?event=${encodeURIComponent(eventId)}`;

/** True when an event, or one of its talks, still needs its details filled in. */
export const needsAttention = (event) =>
  event?.needsDetails === true || (event?.talks || []).some((talk) => talk.needsDetails);

/** The events that list a session from the Session Catalog, with the talks that give it. */
export function eventsGivingSession(events, sessionId) {
  return (events || []).flatMap((event) => {
    const talks = (event.talks || []).filter((talk) => (talk.sessionIds || []).includes(sessionId));
    return talks.length ? [{ event, talks }] : [];
  });
}

export const isDirty = (form, original) => JSON.stringify(form) !== JSON.stringify(original);

/** An empty trip item form, dated on the event's first day when there is one. */
export const emptyTrip = (event) => ({
  title: '',
  date: event?.startDate || '',
  time: '',
  type: 'other',
  notes: '',
  url: '',
});

export const tripFromItem = (item) => ({
  title: item.title || '',
  date: item.date || '',
  time: item.time || '',
  type: item.type || 'other',
  notes: item.notes || '',
  url: item.url || '',
});

export const tripPayload = (trip) => ({
  title: trip.title.trim(),
  date: trip.date,
  time: trip.time,
  type: trip.type,
  notes: trip.notes,
  url: trip.url.trim(),
});

/** Who pays one cost line: its own payer, or the event's when it has none. */
export const payerOfLine = (event, line) =>
  event?.costs?.[line]?.payer || event?.payer || 'undecided';

const sumOf = (values) => {
  const known = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100 : null;
};

/** The estimated and actual totals across the three cost lines (null when nothing is filled in). */
export function costTotals(event) {
  const lines = COST_LINES.map((line) => event?.costs?.[line] || {});
  return {
    estimate: sumOf(lines.map((cost) => cost.estimate)),
    actual: sumOf(lines.map((cost) => cost.actual)),
  };
}

/** An amount for reading, in the event's currency when it has one. '' when empty. */
export function formatMoney(amount, currency = '') {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '';
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
    } catch {
      // An unknown code still reads as a number with the code beside it.
    }
  }
  const number = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency ? `${number} ${currency}` : number;
}

/** "12 May 2031" or "12–14 May 2031" style, from `YYYY-MM-DD` strings, read as calendar days. */
export function formatDays(startDate, endDate = '') {
  const day = (value) => {
    const [y, m, d] = String(value).split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const format = (date) =>
    new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  const start = startDate && day(startDate);
  if (!start) return '';
  const end = endDate && endDate !== startDate && day(endDate);
  return end ? `${format(start)} to ${format(end)}` : format(start);
}

/** Events whose days overlap `event`'s (its own entry left out), so a clash can be named on the page. */
export function overlapping(event, events) {
  if (!event?.startDate) return [];
  const end = event.endDate || event.startDate;
  return (events || []).filter((other) => {
    if (other.id === event.id || !other.startDate || other.status === 'declined') return false;
    const otherEnd = other.endDate || other.startDate;
    return other.startDate <= end && otherEnd >= event.startDate;
  });
}
