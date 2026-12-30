/**
 * setup/handlers.js: the routes behind Integrations, Setup in Admin, for the
 * two things that were done outside the site before: a script for the
 * Telegram bot, and an edit in Terraform for the timers.
 *
 *   GET  cms/setup/telegram             whether the bot can hear the owner
 *   POST cms/setup/telegram/{action}    connect | disconnect
 *   GET  cms/setup/switches             the timers the owner can switch
 *   PUT  cms/setup/switches             { id, on }
 *
 * Everything else on that tab (the calendars, the keys, the assistant's tools)
 * uses the routes those already had.
 *
 * OWNER ONLY, reads included, and never an agent key (none of these is in
 * agent-content/admin-access.js). No answer, log line or audit row holds a
 * token or an address that has one in it.
 */
import { randomUUID } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { AuthoredError, authoredMessage, errorResponse, isAuthoredError } from '../http/error-response.js';
import { connectWebhook, disconnectWebhook, readWebhook } from '../telegram/webhook.js';
import { CONTAINER, DOC_ID, listSwitches, setSwitch } from '../timers/timer-switches.js';

export const SETUP_ROLE = 'super_admin';
const MAX_REQUEST_BYTES = 1024;
const NO_STORE = 'private, no-store';

const reply = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': NO_STORE },
  body: JSON.stringify(body),
});
const withNoStore = (answer) => ({ ...answer, headers: { ...answer.headers, 'Cache-Control': NO_STORE } });

const audit = (ctx, { context, user }, { action, resource, details = {} }) =>
  recordMutationAudit(ctx.store, {
    action,
    actor: { oid: user?.oid, sub: user?.sub },
    resource,
    details,
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });

const TELEGRAM_ACTIONS = Object.freeze({ connect: connectWebhook, disconnect: disconnectWebhook });

const telegramDeps = (ctx, context) => ({ env: ctx.env, fetch: ctx.fetch, log: context });

async function actOnTelegram(ctx, request, context, user) {
  const action = String(request.params?.action || '');
  if (!Object.hasOwn(TELEGRAM_ACTIONS, action)) return reply(404, { ok: false, code: 'NOT_FOUND', error: 'There is no such step.' });
  const telegram = await TELEGRAM_ACTIONS[action](telegramDeps(ctx, context));
  await audit(ctx, { context, user }, { action: `telegram_bot_${action}ed`, resource: 'telegram:webhook' });
  return reply(200, { ok: true, telegram });
}

async function changeSwitch(ctx, request, context, user) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new AuthoredError('That is too large to be a switch.', { code: 'INVALID', status: 400 });
  const { id, on } = read.body || {};
  const timers = await setSwitch({ store: ctx.store, id, on, now: ctx.now, env: ctx.env });
  await audit(ctx, { context, user }, { action: `timer_switched_${on ? 'on' : 'off'}`, resource: `${CONTAINER}:${DOC_ID}`, details: { timer: id } });
  return reply(200, { ok: true, ...timers });
}

function answerFor(error, context, what, request) {
  if (isAuthoredError(error) && Number.isInteger(error.status)) {
    return reply(error.status, { ok: false, code: error.code, error: authoredMessage(error, `Could not ${what}.`) });
  }
  return withNoStore(errorResponse(context, `Failed to ${what}`, error, 500, request));
}

/**
 * @param {{ guard: { requireRole: Function }, store: object, env?: NodeJS.ProcessEnv, fetch?: Function, now?: () => Date, uuid?: () => string }} deps
 */
export function createSetupHandlers({ guard, store, env = process.env, fetch = globalThis.fetch, now = () => new Date(), uuid = randomUUID }) {
  const ctx = { store, env, fetch, now, uuid };
  const guarded = (what, work) => async (request, context) => {
    const auth = await guard.requireRole(request, SETUP_ROLE);
    if (auth.error) return withNoStore(auth.error);
    try {
      return await work(request, context, auth.user);
    } catch (error) {
      return answerFor(error, context, what, request);
    }
  };
  return {
    readTelegram: guarded('ask Telegram', async (_request, context) => reply(200, { ok: true, telegram: await readWebhook(telegramDeps(ctx, context)) })),
    actOnTelegram: guarded('do this with Telegram', (request, context, user) => actOnTelegram(ctx, request, context, user)),
    readSwitches: guarded('read the switches', async () => reply(200, { ok: true, ...(await listSwitches(store, env)) })),
    changeSwitch: guarded('change this switch', (request, context, user) => changeSwitch(ctx, request, context, user)),
  };
}
