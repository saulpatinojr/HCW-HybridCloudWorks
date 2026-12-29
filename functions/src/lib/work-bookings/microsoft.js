/**
 * work-bookings/microsoft.js: the one call this feature makes to Microsoft,
 * a read of the calendar that Bookings writes to.
 *
 * SIGNING IN. The Function App asks as itself (its managed identity), so
 * there is no password, key or stored sign-in. What it may read is decided
 * in Exchange, not in Entra: the role `Application Calendars.Read`, given to
 * this one identity for this one mailbox
 * (https://learn.microsoft.com/exchange/permissions-exo/application-rbac).
 * Any other mailbox answers 403. The runbook has the setup
 * (docs/runbooks/work-bookings.md).
 *
 * WHAT IT ASKS FOR. The start, the end, the title, whether it was cancelled,
 * who was invited and its address in Outlook. Never the text of a meeting, where a guest's own
 * message is.
 *
 * Microsoft's own sentences are never repeated: a failure carries its status
 * and its short code.
 */
import { DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity';
import { AuthoredError } from '../http/error-response.js';
import { fetchWithTimeout } from '../http/fetch-with-timeout.js';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'https://graph.microsoft.com/.default';
const FIELDS = 'id,subject,start,end,isAllDay,isCancelled,attendees,webLink';
/** Short, because the Calendar page waits for it beside its other sources. */
const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 200;
const MAX_PAGES = 5;

export class BookingsReadError extends AuthoredError {
  constructor(message, { status = 502, code = 'MICROSOFT_FAILED', upstream = null } = {}) {
    super(message, { status, code });
    this.upstream = upstream;
  }
}

const REFUSALS = Object.freeze({
  401: ['NOT_ALLOWED', 'Microsoft does not know this site yet. Run the setup, then check again.'],
  403: ['NOT_ALLOWED', 'Microsoft does not let the site read that calendar yet. Run the setup if you have not. After it, Microsoft can take up to two hours.'],
  404: ['NO_MAILBOX', 'Microsoft has no calendar at that address. Check the address.'],
  429: ['BUSY', 'Microsoft asked the site to wait. Try again in a few minutes.'],
});

function refusal(status) {
  const [code, message] = REFUSALS[status] || ['MICROSOFT_FAILED', `Microsoft could not answer just now (HTTP ${status}). Try again in a few minutes.`];
  return new BookingsReadError(message, { code, upstream: status });
}

let shared = null;
/** Built on the first read, so a process that never reads never looks for an identity. */
const siteCredential = () =>
  (shared ??=
    process.env.WEBSITE_INSTANCE_ID || process.env.IDENTITY_ENDPOINT ? new ManagedIdentityCredential() : new DefaultAzureCredential());

async function tokenOf(credential) {
  let answer = null;
  try {
    answer = await credential.getToken(SCOPE);
  } catch {
    // Told below in this module's own words.
  }
  if (!answer?.token) throw new BookingsReadError('The site could not sign in to Microsoft as itself.', { code: 'NO_IDENTITY' });
  return answer.token;
}

async function page(fetch, address, token) {
  let response;
  let body;
  try {
    response = await fetchWithTimeout(fetch, address, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'outlook.timezone="UTC"' },
      redirect: 'error',
      timeoutMs: TIMEOUT_MS,
    });
    body = response.ok ? await response.json() : null;
  } catch {
    throw new BookingsReadError('Microsoft did not answer. Try again in a few minutes.', { code: 'UNREACHABLE' });
  }
  if (!response.ok) throw refusal(response.status);
  if (!Array.isArray(body?.value)) throw refusal(response.status);
  return body;
}

/**
 * Every meeting of the mailbox's main calendar that touches [from, to), as
 * Microsoft answers it.
 *
 * @param {{ mailbox: string, from: Date, to: Date, fetch?: Function, credential?: { getToken: Function } }} ask
 */
export async function readMeetings({ mailbox, from, to, fetch = globalThis.fetch, credential = siteCredential() }) {
  const token = await tokenOf(credential);
  const query = new URLSearchParams({
    startDateTime: from.toISOString(),
    endDateTime: to.toISOString(),
    $select: FIELDS,
    $top: String(PAGE_SIZE),
  });
  const meetings = [];
  let next = `${GRAPH}/users/${encodeURIComponent(mailbox)}/calendarView?${query}`;
  for (let read = 0; next && read < MAX_PAGES; read += 1) {
    const body = await page(fetch, next, token);
    meetings.push(...body.value);
    next = body['@odata.nextLink'] || '';
    // The token is only ever sent to Microsoft Graph.
    if (next && !next.startsWith(`${GRAPH}/`)) throw new BookingsReadError('Microsoft answered with an address this site does not use.');
  }
  return meetings;
}
