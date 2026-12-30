/**
 * work-bookings/microsoft.js: every call this feature makes to Microsoft:
 * the owner's sign-in with a business account, and a read of its calendar.
 *
 * SIGNING IN. The authorization code flow with PKCE
 * (https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow):
 * the browser goes to Microsoft's own page and comes back with a code, which
 * this server exchanges. The app registration is a public client in the
 * owner's own directory, so there is no client secret to store or to renew.
 * It is not the short code that connects the personal account
 * (outlook-calendar/microsoft.js), because a business directory with
 * Microsoft's security defaults on refuses that one
 * (https://learn.microsoft.com/entra/fundamentals/security-defaults). It is
 * not the Function App's own identity either: that lives in another
 * directory than the calendar.
 *
 * WHAT IT MAY DO. `Calendars.ReadBasic`: read the signed-in person's own
 * calendar without the text of a meeting, where a guest's message is. It can
 * change nothing.
 *
 * Microsoft's own sentences are never repeated: a failure carries its status
 * or its number.
 */
import { buildAuthorizationUrl, codeChallengeS256, createCodeVerifier, hashState } from '../ai/mcp-oauth-client.js';
import { PRODUCTION_ORIGINS } from '../auth/cors.js';
import { AuthoredError } from '../http/error-response.js';
import { fetchWithTimeout } from '../http/fetch-with-timeout.js';
import { accountOf, tokensOf } from '../outlook-calendar/microsoft.js';

const LOGIN = 'https://login.microsoftonline.com';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'openid profile email offline_access https://graph.microsoft.com/Calendars.ReadBasic';
const FIELDS = 'id,subject,start,end,isAllDay,isCancelled,attendees,webLink';
/** Short, because the Calendar page waits for it beside its other sources. */
const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 200;
const MAX_PAGES = 5;
/** Where Microsoft sends the browser back to: a page of the admin site (App.jsx), registered on the app word for word. */
export const REDIRECT_URI = `${PRODUCTION_ORIGINS[0]}/admin/calendar/oauth/callback`;
/** A started sign-in is good for ten minutes, once. */
export const PENDING_TTL_MS = 10 * 60_000;

export class BookingsReadError extends AuthoredError {
  constructor(message, { status = 502, code = 'MICROSOFT_FAILED', upstream = null } = {}) {
    super(message, { status, code });
    this.upstream = upstream;
  }
}

/** The sign-in is over: taken away, or run out. */
export class BusinessSignedOutError extends BookingsReadError {
  constructor() {
    super('Your business account is signed out. Connect it again under Calendar, Your other calendars.', { status: 409, code: 'SIGNED_OUT' });
  }
}

const REFUSALS = Object.freeze({
  401: ['NOT_ALLOWED', 'Microsoft did not accept the sign-in. Disconnect the business account and connect it again.'],
  403: ['NOT_ALLOWED', 'Microsoft does not let this account’s calendar be read. Disconnect it and connect it again.'],
  404: ['NO_MAILBOX', 'This account has no calendar in Microsoft 365.'],
  429: ['BUSY', 'Microsoft asked the site to wait. Try again in a few minutes.'],
});

function refusal(status) {
  const [code, message] = REFUSALS[status] || ['MICROSOFT_FAILED', `Microsoft could not answer just now (HTTP ${status}). Try again in a few minutes.`];
  return new BookingsReadError(message, { code, upstream: status });
}

/** One request. Answers `{ status, body }`, the body null when it is not JSON. */
async function send(fetch, address, options) {
  try {
    const response = await fetchWithTimeout(fetch, address, { ...options, redirect: 'error', timeoutMs: TIMEOUT_MS });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    throw new BookingsReadError('Microsoft did not answer. Try again in a few minutes.', { code: 'UNREACHABLE' });
  }
}

/** Microsoft's sign-in for the directory that owns the address: its domain names it. */
const signInFor = (mailbox) => `${LOGIN}/${encodeURIComponent(mailbox.split('@')[1].toLowerCase())}/oauth2/v2.0`;

const askForTokens = (fetch, { mailbox, clientId }, fields) =>
  send(fetch, `${signInFor(mailbox)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: clientId, scope: SCOPE, ...fields }).toString(),
  });

/** Begin a sign-in: the address to open, and what has to be kept to finish it. */
export function startSignIn({ mailbox, clientId, by, now }) {
  const codeVerifier = createCodeVerifier();
  const state = createCodeVerifier();
  const address = new URL(
    buildAuthorizationUrl({
      authorizationEndpoint: `${signInFor(mailbox)}/authorize`,
      clientId,
      redirectUri: REDIRECT_URI,
      codeChallenge: codeChallengeS256(codeVerifier),
      state,
      scope: SCOPE,
    })
  );
  address.searchParams.set('login_hint', mailbox);
  return {
    address: address.href,
    pending: { stateHash: hashState(state), codeVerifier, by, mailbox, clientId, expiresAt: new Date(now().getTime() + PENDING_TTL_MS).toISOString() },
  };
}

/** Whether this person started this sign-in, and not too long ago. */
export const isPending = (pending, { state, by, now }) =>
  Boolean(pending && by) && pending.stateHash === hashState(state) && pending.by === by && Date.parse(pending.expiresAt) > now().getTime();

/** Microsoft says so when the return address is registered for a website with a secret, or for a page. */
const WRONG_PLATFORM = Object.freeze([7000218, 9002327]);

function signInRefusal({ status, body }) {
  if (status >= 500 || !body) return refusal(status);
  const number = Array.isArray(body.error_codes) ? body.error_codes.find(Number.isInteger) : null;
  if (WRONG_PLATFORM.includes(number)) {
    return new BookingsReadError('The app has the return address under the wrong platform. It belongs under Mobile and desktop applications. Run the setup again.', {
      status: 400,
      code: 'APP_REFUSED',
      upstream: status,
    });
  }
  return new BookingsReadError(`Microsoft refused the sign-in${number ? ` (AADSTS${number})` : ''}. Press Connect to try again.`, {
    status: 400,
    code: 'SIGN_IN_REFUSED',
    upstream: status,
  });
}

/** Exchange the code that came back for the tokens and the account's own address. */
export async function finishSignIn({ fetch, pending, code, now }) {
  const answer = await askForTokens(fetch, pending, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: pending.codeVerifier,
  });
  if (answer.status !== 200 || !answer.body?.access_token || !answer.body.refresh_token) throw signInRefusal(answer);
  return { tokens: tokensOf(answer.body, now), account: accountOf(answer.body.id_token) };
}

/** A fresh pair of tokens, or a BusinessSignedOutError when Microsoft says the sign-in is over. */
export async function renewSignIn({ fetch, settings, now }) {
  const { status, body } = await askForTokens(fetch, settings, { grant_type: 'refresh_token', refresh_token: settings.refreshToken });
  if (status === 200 && body?.access_token) return tokensOf(body, now, settings);
  if (status === 400 || status === 401) throw new BusinessSignedOutError();
  throw refusal(status);
}

/**
 * Every meeting of the account's main calendar that touches [from, to), as
 * Microsoft answers it.
 *
 * @param {{ token: string, from: Date, to: Date, fetch?: Function }} ask
 */
export async function readMeetings({ token, from, to, fetch = globalThis.fetch }) {
  const query = new URLSearchParams({
    startDateTime: from.toISOString(),
    endDateTime: to.toISOString(),
    $select: FIELDS,
    $top: String(PAGE_SIZE),
  });
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'outlook.timezone="UTC"' };
  const meetings = [];
  let next = `${GRAPH}/me/calendarView?${query}`;
  for (let read = 0; next && read < MAX_PAGES; read += 1) {
    const { status, body } = await send(fetch, next, { headers });
    if (status !== 200 || !Array.isArray(body?.value)) throw refusal(status);
    meetings.push(...body.value);
    next = body['@odata.nextLink'] || '';
    // The token is only ever sent to Microsoft Graph.
    if (next && !next.startsWith(`${GRAPH}/`)) throw new BookingsReadError('Microsoft answered with an address this site does not use.');
  }
  return meetings;
}
