/**
 * outlook-calendar/microsoft.js: every call this feature makes to Microsoft,
 * and nothing else.
 *
 * SIGNING IN. The device code flow of the Microsoft identity platform
 * (https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code):
 * the page shows a short code, the owner types it on Microsoft's own page
 * and agrees there, and this server collects the sign-in. It is made for an
 * app with no secret of its own, so there is no client secret to store or to
 * renew. `consumers` is Microsoft's name for personal accounts: this
 * connects an Outlook.com calendar, and no work account can be used.
 *
 * WHAT IT MAY DO. `Calendars.ReadWrite` is the smallest permission Microsoft
 * offers that can write a calendar. It covers all of the account's
 * calendars, so this file is where the narrower rule is kept: apart from
 * making and removing the calendar named HCW, every call names that one
 * calendar's id.
 *
 * STAYING SIGNED IN. A refresh token of an app like this lasts 90 days and
 * is replaced each time it is used
 * (https://learn.microsoft.com/entra/identity-platform/refresh-tokens), so
 * it only runs out if nothing is sent for three months, or if the owner
 * takes the access away or changes their password.
 *
 * Microsoft's own sentences are never repeated: a failure carries its status
 * and its short code.
 */
import { AuthoredError } from '../http/error-response.js';
import { fetchWithTimeout } from '../http/fetch-with-timeout.js';

const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'openid profile email offline_access https://graph.microsoft.com/Calendars.ReadWrite';
const TIMEOUT_MS = 20_000;
/** Ask for a new access token when the one held has less than this left. */
const SKEW_MS = 5 * 60_000;
export const CALENDAR_NAME = 'HCW';

/**
 * The mark on every event this site makes: a private property holding the
 * item's id and a fingerprint of what was sent. Only events with it are ever
 * changed or removed, so anything the owner adds to the calendar is safe.
 */
export const MARK = 'String {6c1f0a5e-3d0b-4b8e-9a51-0f4a7d2e9c36} Name hcwBlock';

export class MicrosoftError extends AuthoredError {
  constructor(message, { status = 502, code = 'MICROSOFT_FAILED', upstream = null } = {}) {
    super(message, { status, code });
    this.upstream = upstream;
  }
}

/** The sign-in is over: refused, taken away, or run out. */
export class SignedOutError extends MicrosoftError {
  constructor() {
    super('Outlook is signed out. Connect it again and your dates go out as before.', { status: 409, code: 'SIGNED_OUT' });
  }
}

const parse = (text) => {
  try {
    return JSON.parse(text) || {};
  } catch {
    return {};
  }
};

async function send(fetchImpl, url, options) {
  let response;
  try {
    response = await fetchWithTimeout(fetchImpl, url, { ...options, redirect: 'error', timeoutMs: TIMEOUT_MS });
  } catch {
    throw new MicrosoftError('Microsoft did not answer. Your dates are safe here, and the next check tries again.', { code: 'UNREACHABLE' });
  }
  return { status: response.status, body: parse(await response.text()) };
}

const postForm = (fetchImpl, path, fields) =>
  send(fetchImpl, `${LOGIN}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(fields).toString(),
  });

/** Where the owner types the code; only Microsoft's own address is ever shown. */
function signInAddress(value) {
  try {
    const url = new URL(value);
    const microsoft = /(^|\.)(microsoft|live|microsoftonline)\.com$/.test(url.hostname);
    if (url.protocol === 'https:' && microsoft) return url.href;
  } catch {
    // Not an address: fall through.
  }
  return 'https://www.microsoft.com/link';
}

/** Begin a sign-in: the code to type, where, and until when. */
export async function startSignIn({ fetch, clientId, now }) {
  const { status, body } = await postForm(fetch, 'devicecode', { client_id: clientId, scope: SCOPE });
  if (status !== 200 || typeof body.device_code !== 'string' || typeof body.user_code !== 'string') {
    throw new MicrosoftError(
      'Microsoft did not accept the application id. Check that it is copied whole, that the app allows personal Microsoft accounts, and that public client flows are on.',
      { status: 400, code: 'APP_REFUSED' }
    );
  }
  const seconds = Number(body.expires_in) || 900;
  return {
    deviceCode: body.device_code,
    waiting: {
      code: body.user_code,
      address: signInAddress(body.verification_uri),
      expiresAt: new Date(now().getTime() + seconds * 1000).toISOString(),
    },
  };
}

/** The account's own address from a sign-in's id token, to show which account is connected. */
export function accountOf(idToken) {
  const claims = parse(Buffer.from(String(idToken || '').split('.')[1] || '', 'base64url').toString('utf8'));
  return String(claims.email || claims.preferred_username || '').slice(0, 200);
}

/** What to keep of a token answer; `kept` is the sign-in it renews. */
export function tokensOf(body, now, kept = {}) {
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || kept.refreshToken,
    accessExpiresAt: new Date(now().getTime() + (Number(body.expires_in) || 3600) * 1000).toISOString(),
  };
}

/**
 * Ask once whether the owner has finished signing in.
 *
 * @returns {Promise<{ state: 'waiting' } | { state: 'ended' } | { state: 'connected', tokens: object, account: string }>}
 */
export async function collectSignIn({ fetch, clientId, deviceCode, now }) {
  const { status, body } = await postForm(fetch, 'token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: clientId,
    device_code: deviceCode,
  });
  if (status === 200 && body.access_token && body.refresh_token) {
    return { state: 'connected', tokens: tokensOf(body, now), account: accountOf(body.id_token) };
  }
  if (['authorization_pending', 'slow_down'].includes(body.error) || status >= 500) return { state: 'waiting' };
  return { state: 'ended' };
}

/** A fresh pair of tokens, or a SignedOutError when Microsoft says the sign-in is over. */
async function refresh({ fetch, connection, now }) {
  const { status, body } = await postForm(fetch, 'token', {
    grant_type: 'refresh_token',
    client_id: connection.clientId,
    refresh_token: connection.refreshToken,
    scope: SCOPE,
  });
  if (status === 200 && body.access_token) return tokensOf(body, now, connection);
  if (status === 400 || status === 401) throw new SignedOutError();
  throw new MicrosoftError('Microsoft could not renew the sign-in just now. The next check tries again.');
}

/**
 * The calls on one connection. `onTokens` is told each new pair, so it can be
 * kept before it is used.
 */
export function createGraph({ fetch, connection, now, onTokens }) {
  let tokens = connection;

  const bearer = async () => {
    const left = Date.parse(tokens.accessExpiresAt || '') - now().getTime();
    if (!tokens.accessToken || !(left > SKEW_MS)) {
      const renewed = await refresh({ fetch, connection: { ...connection, ...tokens }, now });
      await onTokens(renewed);
      tokens = renewed;
    }
    return tokens.accessToken;
  };

  const call = async (method, address, body) => {
    const token = await bearer();
    const result = await send(fetch, address, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (result.status < 300 || result.status === 404) return result;
    if (result.status === 401) throw new SignedOutError();
    throw new MicrosoftError(`Outlook refused a change (HTTP ${result.status}). The next check tries again.`, {
      upstream: result.status,
    });
  };

  const inCalendar = (id, rest = '') => `${GRAPH}/me/calendars/${encodeURIComponent(id)}${rest}`;
  const oneEvent = (calendarId, eventId) => inCalendar(calendarId, `/events/${encodeURIComponent(eventId)}`);

  return {
    /** True while the calendar is still there: the owner may have deleted it. */
    hasCalendar: async (id) => (await call('GET', `${inCalendar(id)}?$select=id`)).status === 200,
    makeCalendar: async () => {
      const { body } = await call('POST', `${GRAPH}/me/calendars`, { name: CALENDAR_NAME });
      if (typeof body.id !== 'string') throw new MicrosoftError('Outlook did not make the HCW calendar. The next check tries again.');
      return body.id;
    },
    removeCalendar: (id) => call('DELETE', inCalendar(id)),
    createEvent: (calendarId, event) => call('POST', inCalendar(calendarId, '/events'), event),
    updateEvent: (calendarId, eventId, event) => call('PATCH', oneEvent(calendarId, eventId), event),
    removeEvent: (calendarId, eventId) => call('DELETE', oneEvent(calendarId, eventId)),

    /** The calendar's events that start on or after `fromDay` (all of them without it), each with when it ends and this site's mark or none. */
    async listEvents(calendarId, fromDay = null) {
      const query = new URLSearchParams({
        $select: 'id,subject,showAs,isAllDay,end',
        $expand: `singleValueExtendedProperties($filter=id eq '${MARK}')`,
        $top: '100',
        ...(fromDay ? { $filter: `start/dateTime ge '${fromDay}T00:00:00'` } : {}),
      });
      const events = [];
      let next = `${inCalendar(calendarId, '/events')}?${query}`;
      while (next) {
        const { status, body } = await call('GET', next);
        if (status !== 200 || !Array.isArray(body.value)) throw new MicrosoftError('The HCW calendar could not be read. The next check tries again.');
        events.push(...body.value);
        next = body['@odata.nextLink'] || '';
        // The token is only ever sent to Microsoft Graph.
        if (next && !next.startsWith(`${GRAPH}/`)) throw new MicrosoftError('Outlook answered with an address this site does not use.');
      }
      return events.map((event) => ({
        id: event.id,
        subject: event.subject,
        showAs: event.showAs,
        isAllDay: event.isAllDay === true,
        // Asked for in no time zone, so Outlook answers in UTC, without saying so in the time itself. Null when it gives none.
        end: event.end?.dateTime ? `${event.end.dateTime.slice(0, 19)}Z` : null,
        mark: event.singleValueExtendedProperties?.find(({ id }) => String(id).toLowerCase() === MARK.toLowerCase())?.value ?? null,
      }));
    },
  };
}
