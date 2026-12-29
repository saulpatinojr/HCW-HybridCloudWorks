/**
 * outlook-calendar/handlers.js: the routes behind the Calendar page's
 * "Your other calendars" tab.
 *
 *   GET  cms/outlook-calendar              how it stands
 *   PUT  cms/outlook-calendar              save { clientId?, send?, invite? }
 *   POST cms/outlook-calendar/{action}
 *          connect      begin a sign-in: the code to type at Microsoft
 *          collect      ask whether the sign-in is finished
 *          sync         check and send now
 *          disconnect   take the blocks out of Outlook and forget the sign-in
 *
 * OWNER ONLY, reads included, and never an agent key (none of these is in
 * agent-content/admin-access.js). No answer, log line or audit row holds a
 * token; an audit row names what was changed, never an address.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { AuthoredError, authoredMessage, errorCode, errorResponse, isAuthoredError } from '../http/error-response.js';
import { GROUPS } from './blocks.js';
import { MicrosoftError, collectSignIn, startSignIn } from './microsoft.js';
import { CONTAINER, DOC_ID, SIGNED_OUT, changeConnection, readConnection } from './store.js';
import { graphFor, syncOutlook } from './sync.js';

export const OUTLOOK_ROLE = 'super_admin';
export const MAX_REQUEST_BYTES = 4 * 1024;

const NO_STORE = 'private, no-store';
const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE },
  body: JSON.stringify(body),
});
const withNoStore = (answer) => ({ ...answer, headers: { ...answer.headers, 'Cache-Control': NO_STORE } });

class OutlookInputError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

/** What the page is told: everything but the fields that sign in. */
export function presentConnection(doc) {
  const { status, clientId, send, invite, account = '', connectedAt = null, last = null, waiting = null } = doc;
  return { status, clientId, send, invite, account, connectedAt, last, waiting };
}

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>,;"]{1,64}@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function cleanClientId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!GUID.test(id)) throw new OutlookInputError('The application id is 32 letters and numbers in five groups, like 00000000-0000-0000-0000-000000000001.');
  return id.toLowerCase();
}

function cleanSend(value) {
  if (!isObject(value) || Object.entries(value).some(([key, on]) => !GROUPS.includes(key) || typeof on !== 'boolean')) {
    throw new OutlookInputError('send names what goes out, each true or false.');
  }
  return value;
}

function cleanInvite(value) {
  if (!isObject(value) || typeof value.enabled !== 'boolean') throw new OutlookInputError('invite needs enabled, true or false.');
  const address = typeof value.address === 'string' ? value.address.trim() : '';
  if ((value.enabled || address) && (address.length > 254 || !EMAIL.test(address))) {
    throw new OutlookInputError('Type one whole email address for the invitations.');
  }
  return { enabled: value.enabled, address };
}

const CLEAN = Object.freeze({ clientId: cleanClientId, send: cleanSend, invite: cleanInvite });

/** The settings a save names, each checked. */
function parseSettings(body) {
  if (!isObject(body) || Object.keys(body).length === 0 || Object.keys(body).some((key) => !Object.hasOwn(CLEAN, key))) {
    throw new OutlookInputError('Nothing in this save is a setting of this page.');
  }
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, CLEAN[key](value)]));
}

async function readBody(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new OutlookInputError('That is too large to be a setting.');
  return read.body;
}

const audit = (ctx, context, user, action, fields) =>
  recordMutationAudit(ctx.store, {
    action: `outlook_calendar_${action}`,
    actor: { oid: user?.oid, sub: user?.sub },
    resource: `${CONTAINER}:${DOC_ID}`,
    details: fields ? { fields } : {},
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

const answer = (doc, extra = {}) => reply(200, { ok: true, connection: presentConnection(doc), ...extra });
const sync = (ctx, context) => syncOutlook({ store: ctx.store, fetch: ctx.fetch, now: ctx.now, log: context, collectors: ctx.collectors, notify: ctx.notify });

const read = async (ctx) => answer(await readConnection(ctx.store));

async function save(ctx, request, context, user) {
  const settings = parseSettings(await readBody(request));
  const doc = await changeConnection(ctx.store, (current) => {
    if (settings.clientId && settings.clientId !== current.clientId && current.status === 'connected') {
      throw new OutlookInputError('Disconnect Outlook before you change the application id.');
    }
    return { ...settings, ...(settings.send ? { send: { ...current.send, ...settings.send } } : {}) };
  });
  await audit(ctx, context, user, 'updated', Object.keys(settings));
  return answer(doc);
}

async function connect(ctx, context, user) {
  const { clientId } = await readConnection(ctx.store);
  if (!clientId) throw new OutlookInputError('Save the application id first.');
  const { deviceCode, waiting } = await startSignIn({ fetch: ctx.fetch, clientId, now: ctx.now });
  const doc = await changeConnection(ctx.store, () => ({ deviceCode, waiting }));
  await audit(ctx, context, user, 'connect_started');
  return answer(doc);
}

const ENDED = 'The sign-in was not finished in time, or was turned down. Press Connect for a new code.';

async function collect(ctx, context, user) {
  const started = await readConnection(ctx.store);
  if (!started.deviceCode) return answer(started, { state: 'ended', reason: ENDED });
  const result = await collectSignIn({ fetch: ctx.fetch, clientId: started.clientId, deviceCode: started.deviceCode, now: ctx.now });
  const late = Date.parse(started.waiting?.expiresAt || '') <= ctx.now().getTime();
  if (result.state === 'waiting' && !late) return answer(started, { state: 'waiting' });
  // Only the sign-in that was asked about: a newer Connect keeps its own code.
  const mine = (doc) => doc.deviceCode === started.deviceCode;
  if (result.state !== 'connected') {
    const doc = await changeConnection(ctx.store, (current) => (mine(current) ? { deviceCode: undefined, waiting: undefined } : null));
    return answer(doc, { state: 'ended', reason: ENDED });
  }
  await changeConnection(ctx.store, (current) =>
    mine(current)
      ? {
          ...SIGNED_OUT,
          ...result.tokens,
          status: 'connected',
          connectedAt: ctx.now().toISOString(),
          // Another account has no calendar of ours yet.
          calendarId: current.account === result.account ? current.calendarId : undefined,
          account: result.account,
          last: undefined,
          lease: undefined,
        }
      : null
  );
  await audit(ctx, context, user, 'connected');
  await sync(ctx, context);
  return answer(await readConnection(ctx.store), { state: 'connected' });
}

async function syncNow(ctx, context) {
  await sync(ctx, context);
  return answer(await readConnection(ctx.store));
}

/** Take every block of ours out, and the calendar too when nothing else is on it. */
async function clearCalendar(ctx, connection) {
  if (!connection.calendarId || !connection.refreshToken) return true;
  const graph = graphFor({ store: ctx.store, fetch: ctx.fetch, now: ctx.now, connection });
  if (!(await graph.hasCalendar(connection.calendarId))) return true;
  const events = await graph.listEvents(connection.calendarId);
  if (events.every(({ mark }) => mark)) {
    await graph.removeCalendar(connection.calendarId);
    return true;
  }
  for (const { id } of events.filter(({ mark }) => mark)) await graph.removeEvent(connection.calendarId, id);
  return true;
}

async function disconnect(ctx, context, user) {
  const connection = await readConnection(ctx.store);
  // The sign-in is forgotten whatever Outlook answers, so an outage never keeps it here.
  const cleared = await clearCalendar(ctx, connection).catch((error) => {
    context.warn?.(`[outlook-calendar] the calendar was not cleared (${errorCode(error)})`);
    return false;
  });
  const doc = await changeConnection(ctx.store, () => ({
    ...SIGNED_OUT,
    status: 'off',
    account: undefined,
    connectedAt: undefined,
    lease: undefined,
    last: undefined,
    calendarId: undefined,
  }));
  await audit(ctx, context, user, 'disconnected');
  return answer(doc, { cleared });
}

const ACTIONS = Object.freeze({ connect, collect, sync: syncNow, disconnect });

function answerFor(error, context, what, request) {
  if (isAuthoredError(error) && Number.isInteger(error.status) && (error.status < 500 || error instanceof MicrosoftError)) {
    return reply(error.status, { ok: false, code: error.code, error: authoredMessage(error, `Could not ${what}.`) });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

/**
 * @param {{ guard: { requireRole: Function }, store: object, fetch?: Function, now?: () => Date, uuid?: () => string, collectors?: object, notify?: Function }} deps
 */
export function createOutlookCalendarHandlers({ guard, store, fetch = globalThis.fetch, now = () => new Date(), uuid = randomUUID, collectors, notify = null }) {
  const ctx = { store, fetch, now, uuid, collectors, notify };
  const guarded = (what, work) => async (request, context) => {
    const auth = await guard.requireRole(request, OUTLOOK_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
  return {
    read: guarded('read the Outlook connection', () => read(ctx)),
    save: guarded('save this', (request, context, user) => save(ctx, request, context, user)),
    act: guarded('do this with Outlook', (request, context, user) => {
      const action = String(request.params?.action || '');
      if (!Object.hasOwn(ACTIONS, action)) return reply(404, { ok: false, code: 'NOT_FOUND', error: 'There is no such step.' });
      return ACTIONS[action](ctx, context, user);
    }),
  };
}
