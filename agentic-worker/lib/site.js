/**
 * The worker's calls to the site's four worker routes (the job contract, section 4):
 *
 *   POST {siteUrl}/agentic/v1/claim
 *   POST {siteUrl}/agentic/v1/jobs/{id}/heartbeat
 *   POST {siteUrl}/agentic/v1/jobs/{id}/result
 *   POST {siteUrl}/agentic/v1/jobs/{id}/release
 *
 * Every call carries the worker token in `Authorization: Bearer`, and nothing else
 * that identifies the computer. A redirect is refused rather than followed, so the
 * token can never be carried to another address. A job id is put in a path only if
 * it has the shape the site makes, so an answer cannot steer a call elsewhere.
 *
 * Each call answers `{ status, body, retryAfterMs }`. A network failure or a timeout
 * is `status: 0` with `code` naming the kind of failure (never its text). The body
 * is the parsed JSON, or null.
 */
import { JOB_ID_PATTERN } from './constants.js';
import { readCapped } from './http.js';

/** How long one call to the site may take. */
export const SITE_TIMEOUT_MS = 30_000;
/** The largest answer body read from the site; a claim with its prompt is at most about 33 kB. */
const MAX_BODY_BYTES = 256 * 1024;

/** Retry-After in milliseconds, kept between 1 second and 5 minutes. */
export function retryAfterMs(header) {
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(Math.max(seconds, 1), 300) * 1000;
}

/** The kind of a failed call: a timeout, or the system's code (ECONNREFUSED), never the message. */
export function failureCode(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  const code = error?.cause?.code || error?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'network-error';
}

/** The parsed body, or null when it is empty, not JSON, or larger than MAX_BODY_BYTES (read no further). */
async function readBody(response) {
  const text = await readCapped(response, MAX_BODY_BYTES);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * @param {{ siteUrl: string, getToken: () => Promise<string|null>, fetchFn?: typeof fetch, timeoutMs?: number }} options
 */
export function createSiteClient({ siteUrl, getToken, fetchFn = fetch, timeoutMs = SITE_TIMEOUT_MS }) {
  async function post(path, body) {
    const token = await getToken();
    if (!token) return { status: 0, code: 'no-token', body: null, retryAfterMs: null };
    try {
      const response = await fetchFn(`${siteUrl}/agentic/v1/${path}`, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: response.status, body: await readBody(response), retryAfterMs: retryAfterMs(response.headers.get('retry-after')) };
    } catch (error) {
      return { status: 0, code: failureCode(error), body: null, retryAfterMs: null };
    }
  }

  const jobPath = (id, action) => {
    if (!JOB_ID_PATTERN.test(id)) throw new Error('not a job id the site makes');
    return `jobs/${id}/${action}`;
  };

  return {
    claim: (report) => post('claim', report),
    heartbeat: (id, leaseId) => post(jobPath(id, 'heartbeat'), { leaseId }),
    result: (id, body) => post(jobPath(id, 'result'), body),
    release: (id, leaseId, reason) => post(jobPath(id, 'release'), { leaseId, reason }),
  };
}
