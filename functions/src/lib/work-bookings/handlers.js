/**
 * work-bookings/handlers.js: the routes behind the business account and
 * "Bookings" on the Calendar's "Your other calendars" tab.
 *
 *   GET  cms/work-bookings            the settings, and how the sign-in stands
 *   PUT  cms/work-bookings            save any of { enabled, mailbox, clientId, names }
 *   POST cms/work-bookings/{action}
 *          connect      begin a sign-in: the address at Microsoft to open
 *          finish       { state, code } from the page Microsoft returns to
 *          check        read the calendar now and say what was found
 *          disconnect   forget the sign-in
 *
 * OWNER ONLY, reads included, and never an agent key (none of these is in
 * agent-content/admin-access.js). A check answers two numbers, never a
 * meeting. No answer, log line or audit row holds a token, and an audit row
 * names what changed, never an address.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { BOOKINGS_ROLE, isBooking } from './collector.js';
import { meetingsOf } from './connection.js';
import { BookingsReadError, finishSignIn, isPending, startSignIn } from './microsoft.js';
import { BookingsBusyError, BookingsInputError, CONTAINER, DOC_ID, SIGNED_OUT, changeSettings, parseSettings, readSettings, saveSettings } from './settings.js';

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

/** What the page is told: everything but the fields that sign in. */
const present = ({ enabled, mailbox, names, clientId, status, account = '', connectedAt = null }) => ({
  enabled,
  mailbox,
  names,
  clientId,
  status,
  account,
  connectedAt,
});
const answer = (doc) => reply(200, { ok: true, bookings: present(doc) });
const personOf = (user) => user?.oid || user?.sub || null;

const audit = (ctx, context, user, action, fields) =>
  recordMutationAudit(ctx.store, {
    action: `work_bookings_${action}`,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${DOC_ID}`,
    details: fields ? { fields } : {},
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new BookingsInputError('That is too large to be a setting.');
  return read.body;
}

async function save(ctx, request, context, user) {
  const settings = parseSettings(await readBody(request));
  const doc = await saveSettings(ctx.store, settings);
  await audit(ctx, context, user, 'updated', Object.keys(settings));
  return answer(doc);
}

async function connect(ctx, _request, context, user) {
  const { mailbox, clientId } = await readSettings(ctx.store);
  const by = personOf(user);
  if (!mailbox || !clientId || !by) throw new BookingsInputError('Save the account’s address and the application id first.');
  const { address, pending } = startSignIn({ mailbox, clientId, by, now: ctx.now });
  await changeSettings(ctx.store, () => ({ pending }));
  await audit(ctx, context, user, 'connect_started');
  return reply(200, { ok: true, address });
}

const NOT_THIS_ONE = 'This sign-in was already used, took longer than ten minutes, or was started by somebody else. Press Connect to start again.';

/** Take the sign-in under way out of the document, so its state works once; null when it is not this one. */
async function spend(ctx, state, by) {
  let pending = null;
  await changeSettings(ctx.store, (current) => {
    pending = isPending(current.pending, { state, by, now: ctx.now }) ? current.pending : null;
    return pending && { pending: undefined };
  });
  return pending;
}

async function finish(ctx, request, context, user) {
  const { state, code } = (await readBody(request)) || {};
  if (typeof state !== 'string' || typeof code !== 'string' || !state || !code) {
    throw new BookingsInputError('Microsoft sent you back without a code. Press Connect to start again.');
  }
  const pending = await spend(ctx, state, personOf(user));
  if (!pending) throw new BookingsInputError(NOT_THIS_ONE);
  const { tokens, account } = await finishSignIn({ fetch: ctx.fetch, pending, code, now: ctx.now });
  const at = ctx.now().toISOString();
  const doc = await changeSettings(ctx.store, (current) => {
    // The sign-in is for the address and the app it was started with.
    if (current.mailbox !== pending.mailbox || current.clientId !== pending.clientId) throw new BookingsBusyError();
    // The one reason to connect this account is to see the bookings, so they are switched on with it.
    return { ...SIGNED_OUT, ...tokens, status: 'connected', account, connectedAt: at, renewedAt: at, told: undefined, enabled: current.names.length > 0 };
  });
  await audit(ctx, context, user, 'connected');
  return answer(doc);
}

async function check(ctx) {
  const settings = await readSettings(ctx.store);
  if (settings.names.length === 0) throw new BookingsInputError('Save at least one meeting name first.');
  const from = ctx.now();
  const meetings = await ctx.read({ store: ctx.store, settings, from, to: new Date(from.getTime() + CHECK_DAYS * DAY_MS), fetch: ctx.fetch, now: ctx.now });
  return reply(200, {
    ok: true,
    days: CHECK_DAYS,
    meetings: meetings.length,
    booked: meetings.filter((meeting) => isBooking(meeting, settings.names)).length,
  });
}

async function disconnect(ctx, _request, context, user) {
  const doc = await changeSettings(ctx.store, () => ({
    ...SIGNED_OUT,
    status: 'off',
    enabled: false,
    account: undefined,
    connectedAt: undefined,
    told: undefined,
  }));
  await audit(ctx, context, user, 'disconnected');
  return answer(doc);
}

const ACTIONS = Object.freeze({ connect, finish, check, disconnect });

function answerFor(error, context, what, request) {
  if (isAuthoredError(error) && Number.isInteger(error.status) && (error.status < 500 || error instanceof BookingsReadError)) {
    return reply(error.status, { ok: false, code: error.code, error: authoredMessage(error, `Could not ${what}.`) });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

/**
 * @param {{ guard: { requireRole: Function }, store: object, fetch?: Function, read?: typeof meetingsOf, now?: () => Date, uuid?: () => string }} deps
 */
export function createWorkBookingsHandlers({ guard, store, fetch = globalThis.fetch, read = meetingsOf, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { store, fetch, read, now, uuid };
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
    act: guarded('do this with the business account', (request, context, user) => {
      const action = String(request.params?.action || '');
      if (!Object.hasOwn(ACTIONS, action)) return reply(404, { ok: false, code: 'NOT_FOUND', error: 'There is no such step.' });
      return ACTIONS[action](ctx, request, context, user);
    }),
  };
}
