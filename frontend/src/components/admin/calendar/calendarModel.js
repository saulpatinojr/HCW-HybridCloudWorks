/**
 * The Calendar's pure rules (ADR 0033 §4, Amplify slice): what each kind
 * looks like, which window a view needs, how items fall on local days, and
 * when two of them collide. No React and no fetch, so the page can be read
 * for what it renders and these for what they decide.
 *
 * Every date here is LOCAL to the viewer: the API answers UTC instants and
 * the grid places them on the viewer's day, with the time zone named on the
 * toolbar so a reader in another zone knows what they are looking at.
 */
import {
  Award,
  BadgeCheck,
  BellRing,
  CalendarClock,
  CalendarDays,
  FileText,
  GraduationCap,
  Handshake,
  Headphones,
  Mail,
  Mic2,
  Plane,
  Share2,
  Ticket,
  TicketPercent,
  Wallet,
} from 'lucide-react';

export const VIEWS = Object.freeze(['month', 'week', 'agenda']);

/**
 * Each kind: its word and its icon. The word is in an item's name, in the
 * list and in the opened item; both are in the list of kinds under More
 * filters. What a kind looks like on the calendar is its group's colour and
 * its shape (lib/calendarLook.js).
 */
export const KIND_META = Object.freeze({
  content: {
    label: 'Content',
    Icon: FileText,
  },
  newsletter: {
    label: 'Newsletter',
    Icon: Mail,
  },
  social: {
    label: 'Social',
    Icon: Share2,
  },
  speaking: {
    label: 'Speaking',
    Icon: Mic2,
  },
  // A talk's call-for-papers deadline (#2162): sent by the speaking source,
  // its own kind so it can be shown or hidden apart from the talks.
  'cfp-deadline': {
    label: 'CFP deadline',
    Icon: CalendarClock,
  },
  // A community event the owner marked as applied to or accepted.
  opportunity: {
    label: 'Speaking opportunity',
    Icon: Handshake,
  },
  // The owner's exam dates, and the days their vouchers run out, both kept on
  // the Dates tab of Certifications and shown to the owner only.
  exam: {
    label: 'Exam',
    Icon: GraduationCap,
  },
  voucher: {
    label: 'Voucher',
    Icon: TicketPercent,
  },
  certification: {
    label: 'Certification',
    Icon: Award,
  },
  ambassador: {
    label: 'Ambassador',
    Icon: BadgeCheck,
  },
  audio: {
    label: 'Audio',
    Icon: Headphones,
  },
  // The owner's own dated alerts (lib/calendar-alerts): not content, never
  // scheduled, published or posted. Told apart by the bell and the word.
  alert: {
    label: 'Alert',
    Icon: BellRing,
  },
  // A subscription renewing, from the Cost page's ledger (ADR 0039): a date
  // to know about, never something the calendar can move.
  renewal: {
    label: 'Renewal',
    Icon: Wallet,
  },
  // An event the owner means to attend, and its trip items (#2228): the
  // Events page's, shown to the owner only. Told apart from a talk
  // (Speaking, the microphone) by the ticket and the word.
  attend: {
    label: 'Attending',
    Icon: Ticket,
  },
  // A reminder line (one line and a date) or the end of a price window of an
  // event to attend.
  'attend-deadline': {
    label: 'Event reminder',
    Icon: Plane,
  },
});

export const KINDS = Object.freeze(Object.keys(KIND_META));

export const kindMeta = (kind) =>
  KIND_META[kind] || {
    label: kind,
    Icon: CalendarDays,
  };

const STATUSES = Object.freeze([
  'scheduled',
  'published',
  'sent',
  'failed',
  'deadline',
  'approved',
  'pending',
  'declined',
  'delivered',
]);
/** Statuses of the kinds that have their own, offered only where that kind can be shown. */
const KIND_STATUSES = Object.freeze({
  // The owner's alerts.
  alert: ['open', 'snoozed', 'done'],
  // Events to attend (#2228); `declined` is already in the shared list.
  attend: ['interested', 'submitted', 'accepted', 'registered', 'attending', 'attended'],
  exam: ['booked', 'passed', 'missed'],
});

/** The status filter's choices for a calendar that can show `kinds`. */
export function statusOptions(kinds = KINDS) {
  const extra = Object.entries(KIND_STATUSES).flatMap(([kind, statuses]) =>
    kinds.includes(kind) ? statuses : []
  );
  // A status both lists hold (`accepted`) is offered once.
  return [...new Set([...STATUSES, ...extra])];
}

/** A calendar item's status as the shared StatusBadge reads it. */
export function itemStatus(item) {
  const status = String(item?.status || '').toLowerCase();
  const table = {
    scheduled: {
      id: 'scheduled',
      label: 'Scheduled',
      tone: 'warn',
      help: 'Will happen at the time shown.',
    },
    published: {
      id: 'published',
      label: 'Published',
      tone: 'ok',
      help: 'Went out; visitors can see it.',
    },
    sent: { id: 'sent', label: 'Sent', tone: 'ok', help: 'Resend delivered this issue.' },
    failed: {
      id: 'failed',
      label: 'Failed',
      tone: 'bad',
      help: 'Did not go out. Open it to retry.',
    },
    sending: {
      id: 'sending',
      label: 'Sending',
      tone: 'warn',
      help: 'Mid-send; check the hub before acting.',
    },
    deadline: {
      id: 'deadline',
      label: 'Deadline',
      tone: 'warn',
      help: 'A date to act by, not a publish.',
    },
    // A talk on the Calendar (#2162): accepted is APPROVED, an idea or a
    // proposal still waiting is PENDING.
    approved: { id: 'approved', label: 'Approved', tone: 'ok', help: 'The talk was accepted.' },
    pending: {
      id: 'pending',
      label: 'Pending',
      tone: 'warn',
      help: 'An idea or a proposal not yet decided.',
    },
    accepted: {
      id: 'accepted',
      label: 'Accepted',
      tone: 'ok',
      help: 'The talk was accepted, at this event or for it.',
    },
    proposed: {
      id: 'proposed',
      label: 'Proposed',
      tone: 'warn',
      help: 'Submitted, not yet decided.',
    },
    declined: {
      id: 'declined',
      label: 'Declined',
      tone: 'bad',
      help: 'Not going ahead: a talk that was declined, or an event you are not going to.',
    },
    delivered: { id: 'delivered', label: 'Delivered', tone: 'ok', help: 'The talk was given.' },
    idea: { id: 'idea', label: 'Idea', tone: 'muted', help: 'Not yet proposed.' },
    draft: { id: 'draft', label: 'Draft', tone: 'muted', help: 'Not yet released.' },
    hidden: { id: 'hidden', label: 'Hidden', tone: 'off', help: 'Not shown on the public site.' },
    // An event the owner means to attend (kind `attend`, #2228).
    interested: {
      id: 'interested',
      label: 'Considering',
      tone: 'muted',
      help: 'You might go; nothing booked yet.',
    },
    submitted: {
      id: 'submitted',
      label: 'Talk submitted',
      tone: 'warn',
      help: 'A talk is submitted to this event, not yet decided.',
    },
    attended: { id: 'attended', label: 'Went', tone: 'ok', help: 'You went to this event.' },
    registered: { id: 'registered', label: 'Registered', tone: 'warn', help: 'You have a place.' },
    attending: { id: 'attending', label: 'Going', tone: 'ok', help: 'You are going.' },
    // An exam date (kind `exam`).
    booked: { id: 'booked', label: 'Booked', tone: 'warn', help: 'You have a day for this exam.' },
    passed: { id: 'passed', label: 'Passed', tone: 'ok', help: 'You passed this exam.' },
    missed: {
      id: 'missed',
      label: 'Not passed',
      tone: 'bad',
      help: 'You did not pass, or did not take it.',
    },
    // The owner's alerts (kind `alert`).
    open: { id: 'open', label: 'Open', tone: 'warn', help: 'An alert still to be dealt with.' },
    snoozed: {
      id: 'snoozed',
      label: 'Snoozed',
      tone: 'muted',
      help: 'Hidden from the sign-in pop-up until its snooze ends.',
    },
    done: { id: 'done', label: 'Done', tone: 'ok', help: 'Dealt with.' },
  };
  return (
    table[status] || {
      id: status || 'unknown',
      label: status ? status.replace(/_/g, ' ') : 'Unknown',
      tone: 'muted',
      help: '',
    }
  );
}

const pad = (n) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of a local Date. */
export const dayKeyOf = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The viewer's local day an item falls on. All-day items are placed on their UTC date, whatever the zone. */
export function itemDayKey(item) {
  if (item.allDay) return String(item.start).slice(0, 10);
  const date = new Date(item.start);
  return Number.isNaN(date.getTime()) ? null : dayKeyOf(date);
}

/** Midnight local of a `YYYY-MM-DD`. */
export function dateOfKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const addDays = (date, days) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** The first Sunday on or before the month's first day, and the Saturday closing its last week. */
export function monthGridDays(cursor) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = addDays(first, -first.getDay());
  const days = [];
  for (let i = 0; i < 42; i += 1) days.push(addDays(start, i));
  // Six rows only when the month needs them.
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  return days.filter((_, index) => index < 35 || days[35] <= last);
}

export function weekDays(cursor) {
  const start = addDays(startOfDay(cursor), -cursor.getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The [from, to) window the API is asked for, in local time, for the view at `cursor`. */
export function rangeFor(view, cursor) {
  if (view === 'week') {
    const days = weekDays(cursor);
    return { from: days[0], to: addDays(days[6], 1) };
  }
  if (view === 'agenda' || view === 'soon') {
    const from = startOfDay(cursor);
    return { from, to: addDays(from, view === 'soon' ? 60 : 30) };
  }
  const days = monthGridDays(cursor);
  return { from: days[0], to: addDays(days[days.length - 1], 1) };
}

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

/** Where the cursor goes for the previous or next page of a view. */
export function stepCursor(view, cursor, delta) {
  if (view === 'month') return new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
  if (view === 'week') return addDays(cursor, 7 * delta);
  return addDays(cursor, 30 * delta);
}

export function rangeLabel(view, cursor) {
  const long = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
  if (view === 'month') return long.format(cursor);
  const { from, to } = rangeFor(view, cursor);
  const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  return `${short.format(from)} to ${short.format(addDays(to, -1))}, ${addDays(to, -1).getFullYear()}`;
}

/** A talk status from a server deployed before #2162, as the Calendar now names it. */
const OLDER_TALK_STATUS = Object.freeze({
  accepted: 'approved',
  declined: 'declined',
  delivered: 'delivered',
});

/**
 * A speaking item read from a server deployed before #2162, in the shape the
 * current server sends, so the page works the same against either. That
 * server sent a talk's CFP deadline as kind `speaking` (marked by
 * `meta.deadline`) and the talk's stored status as it was; the current server
 * sends kind `cfp-deadline`, the Approved/Pending words and `meta.label`,
 * which is how an item from the older server is told apart. Such an item is
 * marked `meta.olderServer`, so the page can say what still waits for the
 * server deploy (a talk over several days is on its first day only).
 */
export function fromOlderServer(item) {
  if (item?.kind !== 'speaking' || item.meta?.label) return item;
  const meta = { ...(item.meta || {}), olderServer: true };
  if (meta.deadline === 'cfp') return { ...item, kind: 'cfp-deadline', allDay: true, meta };
  meta.hidden = item.status === 'hidden';
  return { ...item, status: OLDER_TALK_STATUS[item.status] || 'pending', meta };
}

/** The most days one item is drawn on; a longer range is a bad record, not a talk. */
export const MAX_SPAN_DAYS = 62;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every day an item is drawn on. An all-day item with an `end` on a later
 * date (a talk over several days, #2162) is on each day from its start to its
 * end, both included; anything else is on its one day. A timed `end` (an
 * alert's half hour) never spreads an item onto the next day.
 */
export function itemDayKeys(item) {
  const first = itemDayKey(item);
  if (!first) return [];
  const last = item.allDay && item.end ? String(item.end).slice(0, 10) : first;
  const keys = [first];
  const start = Date.parse(`${first}T00:00:00.000Z`);
  if (!DAY_KEY.test(last) || Number.isNaN(start)) return keys;
  for (let at = start; keys.length < MAX_SPAN_DAYS;) {
    at += 86_400_000;
    const key = new Date(at).toISOString().slice(0, 10);
    if (key > last) break;
    keys.push(key);
  }
  return keys;
}

/** Items grouped by local day key, each day's list by start time. */
export function groupByDay(items) {
  const days = new Map();
  for (const item of items || []) {
    for (const key of itemDayKeys(item)) {
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(item);
    }
  }
  for (const list of days.values()) list.sort(byStart);
  return days;
}

/** All-day items first, then by start. */
function byStart(a, b) {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  return String(a.start).localeCompare(String(b.start));
}

// The toolbar's narrowing and the grid's collision rule live in sibling modules
// (PR #841); re-exported here so the public API of calendarModel is unchanged.
export { applyFilters, channelsOf } from './calendarFilters';
export { SLOT_MS, findConflicts, overlapsOf } from './calendarConflicts';

/** True when `day` (local midnight) is before today. */
export const isPastDay = (day, now = new Date()) =>
  startOfDay(day).getTime() < startOfDay(now).getTime();

/** A local day plus `HH:MM` as an instant, or null when the time does not parse. */
export function combineDateTime(day, time) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(time || ''));
  if (!match) return null;
  const date = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Number(match[1]),
    Number(match[2]),
    0,
    0
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `HH:MM` local of an instant, for a time input. */
export function timeInputValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '09:00';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatWhen(iso, allDay = false) {
  const date = allDay ? dateOfKey(String(iso).slice(0, 10)) : new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(allDay ? {} : { hour: 'numeric', minute: '2-digit' }),
  }).format(date);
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

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** A content record waiting for a date: approved or forge-ready, not live, no schedule. */
export function isUnscheduled(item) {
  const status = String(item?.contentStatus || '');
  if (item?.Live === true || item?.scheduledPublishDate) return false;
  return ['approved', 'forge_ready', 'ready_to_publish', 'approved_blog'].includes(status);
}

/** Content items a schedule may be dragged onto a day: scheduled content, not published, not failed-and-live. */
export const isReschedulable = (item) =>
  item?.kind === 'content' && ['scheduled', 'failed'].includes(item.status);

/** The type of what is dragged from one day to another. */
export const DRAG_TYPE = 'application/x-contentforge-calendar';

/** The query string Share and Schedule Social carry so the composer preselects the content. */
export const socialComposeHref = (contentId) =>
  `/admin/social-hub?tab=compose${contentId ? `&contentId=${encodeURIComponent(contentId)}` : ''}`;
