/**
 * vendor-refusal.js — the HTTP answer a summary route gives when the vendor it
 * reads refused, failed or answered something it cannot read.
 *
 * Shared by the Health page's Code and Security tab (code-quality/
 * qlty-summary.js) and its Security findings tab (security-findings/
 * aikido-summary.js), which answer a vendor's failure the same way:
 *
 *   - a 429 is passed on as 429 with the vendor's Retry-After (1 s to 1 hour,
 *     60 s when it gave none), so the page can say when to try again;
 *   - anything else, including a 2xx whose body was not the shape expected
 *     (`unreadable`), is a 502, never a success counted as zero.
 *
 * The log line is content-free: the route, the vendor's HTTP status and the
 * invocation id. No body, URL or token is logged or returned.
 */

/** A JSON HTTP answer in the shape the Functions handlers return. */
export const jsonAnswer = (status, body, headers = {}) => ({
  status,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** The invocation id, for tying a log line to its run. */
export const invocationRef = (context) => `[invocation ${context?.invocationId ?? 'unknown'}]`;

/**
 * @param {string} vendor the vendor's name, as the page shows it ("Qlty", "Aikido")
 * @param {string} route the route's name, for the log line
 * @param {{ status?: number, unreadable?: boolean, retryAfter?: string|null }} result
 * @param {{ warn?: Function, invocationId?: string }} context
 */
export function vendorRefusal(vendor, route, result, context) {
  const status = result?.status ?? 0;
  const unreadable = result?.unreadable === true;
  context.warn?.(`${route} ${vendor} HTTP ${status}${unreadable ? ' unreadable body' : ''} ${invocationRef(context)}`);
  let error = `No answer from ${vendor}`;
  if (unreadable) error = `${vendor} answered ${status} with a body this route cannot read`;
  else if (status) error = `${vendor} answered ${status}`;
  if (status !== 429) return jsonAnswer(502, { ok: false, status, error });
  const seconds = Number.parseInt(String(result?.retryAfter ?? ''), 10);
  const retryAfterSeconds = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 60;
  return jsonAnswer(
    429,
    { ok: false, status, retryAfterSeconds, error },
    { 'Retry-After': String(retryAfterSeconds) },
  );
}
