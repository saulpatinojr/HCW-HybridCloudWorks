import { useEffect, useState } from 'react';
import { fetchLabsHostReferral } from '@/lib/publicApi';

/**
 * The owner's host referral link for the labs pages (owner decision
 * 2026-12-05): set on Admin → Labs → Settings and read from
 * GET public/labs/host-referral, never written into a file. Read once per
 * page load and shared by every mount.
 *
 * Until the answer arrives, and for good when it says nothing usable, the
 * link is '' and the referral line renders nothing. That is also what the
 * pre-renderer emits: effects do not run during server rendering, so the
 * build never calls the API, the HTML it writes has no line, and the line
 * appears after hydration. A 404 (a server from before the route existed)
 * is a missing link, not an error, so it is not even logged.
 */

let pending = null;
let settled = null;

/**
 * The link from a response body, or '' when the body does not carry an
 * https link: the server already refuses anything else, and this keeps a
 * malformed answer from ever reaching an href.
 */
export function readHostReferralUrl(body) {
  const value = body && typeof body === 'object' ? body.hostReferralUrl : '';
  if (typeof value !== 'string') return '';
  return isHostReferralUrl(value.trim()) ? value.trim() : '';
}

/** The longest link the server stores; it refuses anything longer. */
export const HOST_REFERRAL_MAX_LENGTH = 2048;

/**
 * Whether a link is one the server takes and the page may render: a full
 * https link with a host, no user name or password, no spaces, quotes,
 * angle brackets, backticks, backslashes or control and invisible
 * characters, and at most 2048 characters.
 * The same rule as the server's `normalizeLabsPublic`.
 */
export function isHostReferralUrl(link) {
  return typeof link === 'string' && LINK_CHECKS.every((check) => check(link));
}

/** Each rule a link must pass, in the order they are cheapest to run. */
const LINK_CHECKS = [
  (link) => link.length <= HOST_REFERRAL_MAX_LENGTH,
  (link) => /^https:\/\/[^\s/?#@]+(?:[/?#]|$)/.test(link),
  (link) => !/[\s<>"'`\\]/.test(link),
  (link) => !/[\p{Cc}\p{Cf}]/u.test(link),
  (link) => parsesWithHost(link),
];

/** Whether the link parses as an https address with a host name, as the server checks. */
function parsesWithHost(link) {
  try {
    const parsed = new URL(link);
    const credentials = parsed.username || parsed.password;
    return parsed.protocol === 'https:' && parsed.hostname !== '' && !credentials;
  } catch {
    return false;
  }
}

/** One request per page load; a failure settles on '' rather than retrying. */
export function loadHostReferralUrl() {
  pending ??= Promise.resolve()
    .then(() => fetchLabsHostReferral())
    .then((body) => readHostReferralUrl(body))
    .catch((error) => {
      console.warn('The labs referral link could not be loaded; the line stays hidden.', error);
      return '';
    })
    .then((link) => {
      settled = link;
      return link;
    });
  return pending;
}

/** Test seam: forget the page load's answer. */
export function resetHostReferralUrl() {
  pending = null;
  settled = null;
}

export default function useHostReferralUrl() {
  const [link, setLink] = useState(() => settled ?? '');

  useEffect(() => {
    let live = true;
    loadHostReferralUrl().then((next) => {
      if (live) setLink(next);
    });
    return () => {
      live = false;
    };
  }, []);

  return link;
}
