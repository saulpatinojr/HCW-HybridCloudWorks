/**
 * work-bookings/collector.js: the meetings visitors book with the owner in
 * Microsoft Bookings, as a Calendar source. Kind `booking`.
 *
 * READ, NEVER KEPT. The bookings are read from Microsoft each time the
 * Calendar is, so one that moves or is cancelled is right at once, and no
 * guest's name is ever in this site's database.
 *
 * ONLY THE BOOKINGS. The calendar holds the owner's other meetings too.
 * Bookings titles a meeting with the name of its meeting type, so a meeting
 * is shown only when its title has one of the names the owner saved. The
 * others are dropped here and go into no answer and no log.
 *
 * OWNER ONLY: lib/calendar.js runs it only for a person with the owner's
 * role (OWNER_ONLY_SOURCES).
 */
import { item, text } from '../calendar/items.js';
import { meetingsOf } from './connection.js';
import { CONTAINER, readSettings } from './settings.js';

export const BOOKINGS_ROLE = 'super_admin';
/** Where the settings are: the Calendar's "Your other calendars" tab. */
export const BOOKINGS_HREF = '/admin/calendar?tab=outside#bookings';

const OUTLOOK_HOSTS = Object.freeze(['outlook.office365.com', 'outlook.office.com', 'outlook.cloud.microsoft']);

const plain = (value) => text(value).toLowerCase();

/** Whether a meeting is one that was booked: its title has a saved name, and it is still on. */
export function isBooking(meeting, names) {
  const title = plain(meeting?.subject);
  return !meeting?.isCancelled && names.some((name) => title.includes(plain(name)));
}

/** Microsoft's `2027-01-05T15:00:00.0000000`, asked for in UTC, as an ISO instant; null when it is not one. */
function instantOf(when) {
  const at = Date.parse(`${String(when?.dateTime || '').replace(/(\.\d{3})\d*$/, '$1').replace(/Z$/, '')}Z`);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** The first person invited who is not the owner; `owner` has the owner's own addresses. */
function guestOf({ attendees }, owner) {
  const people = Array.isArray(attendees) ? attendees.map((one) => one?.emailAddress || {}) : [];
  const guest = people.find(({ address }) => !owner.includes(plain(address)));
  return text(guest?.name || guest?.address) || null;
}

/** The meeting's own page in Outlook on the web, or null when the answer has any other address. */
function linkOf({ webLink }) {
  const url = URL.canParse(webLink) ? new URL(webLink) : null;
  return url?.protocol === 'https:' && OUTLOOK_HOSTS.includes(url.hostname) ? url.href : null;
}

function bookingItem(meeting, owner) {
  const start = instantOf(meeting.start);
  if (!start || typeof meeting.id !== 'string') return null;
  const guest = guestOf(meeting, owner);
  const name = text(meeting.subject);
  // Bookings may already have put the guest in the title.
  const title = guest && !plain(name).includes(plain(guest)) ? `${name}: ${guest}` : name;
  return item({
    id: `booking:${meeting.id}`,
    kind: 'booking',
    title,
    start,
    end: instantOf(meeting.end),
    allDay: meeting.isAllDay === true,
    status: 'booked',
    href: BOOKINGS_HREF,
    sourceId: meeting.id,
    sourceCollection: CONTAINER,
    meta: { guest, link: linkOf(meeting) },
  });
}

/** The bookings in the window; none while the owner has not connected an account and switched this on. */
export async function collectBookings({ store, from, to, read = meetingsOf }) {
  const settings = await readSettings(store);
  if (!settings.enabled || settings.status === 'off' || settings.names.length === 0) return [];
  // The address typed and the one signed in with can be two names of one account.
  const owner = [settings.mailbox, settings.account].map(plain);
  const meetings = await read({ store, settings, from, to });
  return meetings
    .filter((meeting) => isBooking(meeting, settings.names))
    .map((meeting) => bookingItem(meeting, owner))
    .filter(Boolean);
}
