/**
 * work-bookings/handlers.js: the routes behind "Bookings" on the Calendar's
 * "Your other calendars" tab.
 *
 *   GET  cms/work-bookings         the settings
 *   PUT  cms/work-bookings         save any of { enabled, mailbox, names }
 *   POST cms/work-bookings/check   read the calendar now and say what was found
 *
 * OWNER ONLY, reads included, and never an agent key (none of these is in
 * agent-content/admin-access.js). A check answers two numbers, never a
 * meeting. An audit row names the settings that changed, never an address.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { BOOKINGS_ROLE, isBooking } from './collector.js';
import { BookingsReadError, readMeetings } from './microsoft.js';
import { BookingsInputError, CONTAINER, DOC_ID, isComplete, parseSettings, readSettings, saveSettings } from './settings.js';

export const MAX_REQUEST_BYTES = 8 * 1024;
/** How far ahead a check looks. */
export const CHECK_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const NO_STORE = 'private, no-store';
const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE },
  body: JSON.stringify(body),
});
const withNoStore = (answer) => ({ ...answer, headers: { ...answer.headers, 'Cache-Control': NO_STORE } });

const present = ({ enabled, mailbox, names }) => ({ enabled, mailbox, names });
const answer = (doc) => reply(200, { ok: true, bookings: present(doc) });

async function save(ctx, request, context, user) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new BookingsInputError('That is too large to be a setting.');
  const settings = parseSettings(read.body);
  const doc = await saveSettings(ctx.store, settings);
  await recordMutationAudit(ctx.store, {
    action: 'work_bookings_updated',
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${DOC_ID}`,
    details: { fields: Object.keys(settings) },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });
  return answer(doc);
}

async function check(ctx) {
  const settings = await readSettings(ctx.store);
  if (!isComplete(settings)) throw new BookingsInputError('Save the calendar’s address and at least one meeting name first.');
  const from = ctx.now();
  const meetings = await ctx.read({ mailbox: settings.mailbox, from, to: new Date(from.getTime() + CHECK_DAYS * DAY_MS) });
  return reply(200, {
    ok: true,
    days: CHECK_DAYS,
    meetings: meetings.length,
    booked: meetings.filter((meeting) => isBooking(meeting, settings.names)).length,
  });
}

function answerFor(error, context, what, request) {
  if (isAuthoredError(error) && Number.isInteger(error.status) && (error.status < 500 || error instanceof BookingsReadError)) {
    return reply(error.status, { ok: false, code: error.code, error: authoredMessage(error, `Could not ${what}.`) });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

/**
 * @param {{ guard: { requireRole: Function }, store: object, read?: typeof readMeetings, now?: () => Date, uuid?: () => string }} deps
 */
export function createWorkBookingsHandlers({ guard, store, read = readMeetings, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { store, read, now, uuid };
  const guarded = (what, work) => async (request, context) => {
    const auth = await guard.requireRole(request, BOOKINGS_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
  return {
    read: guarded('read the bookings settings', async () => answer(await readSettings(store))),
    save: guarded('save this', (request, context, user) => save(ctx, request, context, user)),
    check: guarded('read the calendar', () => check(ctx)),
  };
}
