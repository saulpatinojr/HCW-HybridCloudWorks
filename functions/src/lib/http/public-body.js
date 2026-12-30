/**
 * public-body.js — the JSON body of a route anyone can call, read under a
 * byte limit.
 *
 * A route that calls `request.json()` parses whatever is sent. The routes
 * that need no sign-in read their body here instead: the bytes are counted
 * (bounded-body.js) and a body over the route's limit is refused before any
 * of it is parsed. Each route names its own limit as a constant, with the
 * reason.
 *
 * What this does not do: keep a large request out of memory. This app does
 * not turn on HTTP streams (`app.setup({ enableHttpStream: true })`), and
 * without that the host loads the entire body before the handler runs
 * (https://learn.microsoft.com/javascript/api/@azure/functions/setupoptions).
 * So the limit saves the parse and everything after it, not the first copy.
 * The host's own ceiling for every route is the app setting
 * FUNCTIONS_REQUEST_BODY_SIZE_LIMIT
 * (docs/decisions/0040-interviews-from-the-admin.md); it is app-wide, so it
 * stays where uploads need it and the small limits live here, per route.
 *
 * What comes back is one of three things, so a route keeps the answer it
 * already gave for a body that is not JSON:
 *
 *   { body }                   the parsed JSON, whatever its type
 *   { body: null, malformed }  not JSON (or no body at all)
 *   { tooLarge, response }     over the limit, with the 413 to answer
 *
 * The 413 goes through the error door (error-response.js). It is logged as a
 * warning with a code and no content: nothing of the body is kept or printed.
 */
import { readTextWithin } from './bounded-body.js';
import { AuthoredError, errorResponse } from './error-response.js';

/** The sentence a caller reads when the body is over the route's limit. */
export const BODY_TOO_LARGE_MESSAGE = 'The request is too large.';

/** The 413 for a body over the limit: the door's shape, logged as a warning. */
export function bodyTooLargeResponse(context, request = null) {
  const refusal = new AuthoredError(BODY_TOO_LARGE_MESSAGE, { code: 'BODY_TOO_LARGE', status: 413 });
  return errorResponse(context, BODY_TOO_LARGE_MESSAGE, refusal, 413, request);
}

/** True when the request has a body stream or a text() to read under the limit. */
const canReadText = (request) =>
  typeof request?.body?.getReader === 'function' || typeof request?.text === 'function';

/** A length the caller declared that is already over the limit. */
function declaredOver(request, maxBytes) {
  const declared = Number(request?.headers?.get?.('content-length'));
  return Number.isFinite(declared) && declared > maxBytes;
}

/** `{ body }` for JSON text, or the malformed answer. */
function parsed(text) {
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { body: null, malformed: true };
  }
}

/**
 * A request with neither a stream nor text() (a test double with only
 * json()): the declared length is still held to the limit.
 */
async function readJsonOnly(request, maxBytes) {
  if (declaredOver(request, maxBytes)) return { tooLarge: true };
  try {
    return { body: await request.json() };
  } catch {
    return { body: null, malformed: true };
  }
}

/**
 * The same read with no answer attached, for a route that must not answer
 * an error status (a webhook whose sender tries a refused call again).
 *
 * @param {object} request - the HTTP request
 * @param {number} maxBytes - the route's limit
 * @returns {Promise<{ body: unknown, malformed?: true } | { tooLarge: true }>}
 */
export async function readJsonUnder(request, maxBytes) {
  if (!canReadText(request)) return readJsonOnly(request, maxBytes);
  const read = await readTextWithin(request, maxBytes).catch(() => ({ tooLarge: false, text: '' }));
  return read.tooLarge ? { tooLarge: true } : parsed(read.text);
}

/**
 * Read a public route's JSON body under `maxBytes`.
 *
 * @param {object} request - the HTTP request
 * @param {object} context - the invocation context, for the 413's log line
 * @param {number} maxBytes - the route's limit
 * @returns {Promise<{ body: unknown, malformed?: true } | { tooLarge: true, response: object }>}
 */
export async function readPublicJson(request, context, maxBytes) {
  const read = await readJsonUnder(request, maxBytes);
  return read.tooLarge ? { tooLarge: true, response: bodyTooLargeResponse(context, request) } : read;
}
