/**
 * telegram/webhook.js: telling Telegram where this site listens for the bot,
 * the step that has to be done again after every new bot token. It was a
 * script on a computer (scripts/cutover/04-telegram-webhook.ps1); this is the
 * same step behind the Setup tab's Connect button.
 *
 * Sending to the owner needs none of it. This is the way back: the owner's
 * answers and commands (bot.js).
 *
 * THE TOKEN IS IN EVERY ADDRESS. Telegram's API puts it in the path, so no
 * error, log line or answer here may carry an address or a transport's own
 * sentence: only a code, or words written here.
 */
import { readKey } from '../ai/router.js';
import { AuthoredError, errorCode } from '../http/error-response.js';
import { fetchWithTimeout } from '../http/fetch-with-timeout.js';
import { createSender, expectedWebhookSecret } from './bot.js';

const TIMEOUT_MS = 15_000;
/** Where the receiver is (functions/telegram-http.js), as the public reaches it. */
export const WEBHOOK_URL = 'https://api-azure.hybridcloudworks.com/api/telegram/webhook';
/** What the owner is sent when the bot is connected: the proof that it works, on the phone. */
export const HELLO = 'Your bot is connected. Send /help to see what it can do.';

class TelegramError extends AuthoredError {}

const NO_TOKEN = 'Save your bot’s token first, then press Connect.';
const REFUSED = 'Telegram did not accept the bot’s token. Save a new one from BotFather, then press Connect.';
const NO_ANSWER = 'Telegram could not be reached just now. Try again in a minute.';

/**
 * One call of the bot's API. Answers Telegram's `result`; anything else is an
 * error in this module's words.
 */
async function call({ env, fetch, log }, method, body) {
  const token = readKey(env, 'TELEGRAM_BOT_TOKEN');
  if (!token) throw new TelegramError(NO_TOKEN, { code: 'NO_TOKEN', status: 409 });
  let response;
  let answer;
  try {
    response = await fetchWithTimeout(fetch, `https://api.telegram.org/bot${encodeURIComponent(token).replaceAll('%3A', ':')}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      timeoutMs: TIMEOUT_MS,
    });
    answer = await response.json();
  } catch (error) {
    log?.warn?.(`[telegram] ${method} got no usable answer (${errorCode(error)})`);
    throw new TelegramError(NO_ANSWER, { code: 'UNREACHABLE', status: 502 });
  }
  if (response.ok && answer?.ok) return answer.result;
  // 401 and 404 are both how Telegram answers a token it does not know.
  if (response.status === 401 || response.status === 404) throw new TelegramError(REFUSED, { code: 'TOKEN_REFUSED', status: 409 });
  log?.warn?.(`[telegram] ${method} was answered ${response.status}`);
  throw new TelegramError(NO_ANSWER, { code: 'TELEGRAM_FAILED', status: 502 });
}

/**
 * How the way back stands: `connected`, `off` (Telegram has no address, as
 * after a new token) or `elsewhere` (it has another one). `failedAt` is the
 * last time Telegram could not deliver here, or null.
 */
function stateOf(info) {
  const address = typeof info?.url === 'string' ? info.url : '';
  const failed = Number.isInteger(info?.last_error_date) ? new Date(info.last_error_date * 1000).toISOString() : null;
  if (!address) return { status: 'off', failedAt: null };
  return { status: address === WEBHOOK_URL ? 'connected' : 'elsewhere', failedAt: failed };
}

/** A missing token is a state of the page, not a failure of it. */
export async function readWebhook(deps) {
  if (!readKey(deps.env, 'TELEGRAM_BOT_TOKEN')) return { status: 'no-token', failedAt: null };
  return stateOf(await call(deps, 'getWebhookInfo'));
}

/**
 * Give Telegram this site's address and the secret it must show, look that
 * it took it, and send the owner one line. `told` is false when the address
 * is set and that line was not sent, which points at the chat id.
 */
export async function connectWebhook(deps) {
  await call(deps, 'setWebhook', {
    url: WEBHOOK_URL,
    secret_token: expectedWebhookSecret(deps.env),
    allowed_updates: ['message'],
    // What was sent to a bot nobody listened to is old by now.
    drop_pending_updates: true,
  });
  const state = stateOf(await call(deps, 'getWebhookInfo'));
  const { sent } = await createSender(deps)(HELLO).catch(() => ({ sent: false }));
  // Telegram may still name a failure from before this press.
  return { ...state, failedAt: null, told: sent };
}

/** Take the address away: the site can still send, and no longer listens. */
export async function disconnectWebhook(deps) {
  await call(deps, 'deleteWebhook', { drop_pending_updates: true });
  return { status: 'off', failedAt: null };
}
