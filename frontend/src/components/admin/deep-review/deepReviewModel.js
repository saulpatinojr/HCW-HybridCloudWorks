/**
 * What the Deep review panel shows, worked out from the review stored on the
 * draft (functions lib/content/deep-review, ADR 0051). Pure, so the panel's
 * words and tones are tested without rendering.
 */

/** Same rule as the server's model.js: a run longer than this died without writing its end. */
export const RUNNING_STALE_MS = 20 * 60 * 1000;
/** Clock drift a start time may have; one further ahead was not written by the job (server model.js). */
const FUTURE_SLACK_MS = 5 * 60 * 1000;

export const DEEP_REVIEW_JOB_TYPE = 'deep-review';

export const VERDICT_INFO = Object.freeze({
  SIGN_OFF: {
    label: 'Signed off',
    tone: 'ok',
    help: 'Nothing to fix. The review does not hold publishing.',
  },
  SIGN_OFF_WITH_FIXES: {
    label: 'Sign-off with fixes',
    tone: 'warn',
    help: 'Nothing blocks publishing, but the findings below are worth fixing first.',
  },
  CHANGES_REQUIRED: {
    label: 'Changes required',
    tone: 'bad',
    help: 'Publishing is blocked until the blocking findings are fixed and the review is run again.',
  },
});

export const SEVERITY_TONE = Object.freeze({
  high: 'bad',
  medium: 'warn',
  low: 'outline',
  note: 'secondary',
});

export const CLAIM_STATUS_INFO = Object.freeze({
  verified: { label: 'Verified', tone: 'ok' },
  incorrect: { label: 'Incorrect', tone: 'bad' },
  unverified: { label: 'Unverified', tone: 'warn' },
  opinion: { label: 'Opinion', tone: 'secondary' },
});

/**
 * The fingerprint the server stores as `contentHash`: the first 16 hex digits
 * of SHA-256 over title, subtitle and body joined by newlines. Null where the
 * browser cannot hash, so the panel then says nothing about staleness rather
 * than guessing.
 */
export async function contentHashOf({ title = '', subtitle = '', body = '' }) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const text = `${String(title).trim()}\n${String(subtitle).trim()}\n${String(body).trim()}`;
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

/**
 * Where the stored review stands.
 *
 * @param {object|null} review - the draft's `deepReview`
 * @param {number} nowMs
 * @returns {'none'|'running'|'complete'|'failed'}
 */
export function reviewStateOf(review, nowMs = Date.now()) {
  if (!review || typeof review !== 'object') return 'none';
  if (review.status === 'running') {
    const started = Date.parse(review.startedAt || '');
    const live =
      Number.isFinite(started) &&
      nowMs - started <= RUNNING_STALE_MS &&
      started - nowMs <= FUTURE_SLACK_MS;
    return live ? 'running' : 'failed';
  }
  if (review.status === 'failed') return 'failed';
  return VERDICT_INFO[review.verdict] ? 'complete' : 'failed';
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "43 claims: 37 verified, 4 incorrect, 1 unverified, 1 opinion". */
export function claimsLine(summary = {}) {
  const parts = [
    ['verified', summary.verified],
    ['incorrect', summary.incorrect],
    ['unverified', summary.unverified],
    [Number(summary.opinion) === 1 ? 'opinion' : 'opinions', summary.opinion],
  ]
    .filter(([, n]) => Number(n) > 0)
    .map(([word, n]) => `${n} ${word}`);
  const head = plural(Number(summary.claims) || 0, 'claim');
  return parts.length ? `${head}: ${parts.join(', ')}` : head;
}

/** "9 findings, 2 blocking". */
export function findingsLine(summary = {}, findings = []) {
  const blocking = Number(summary.blocking) || 0;
  return `${plural(findings.length, 'finding')}${blocking ? `, ${blocking} blocking` : ''}`;
}

/** Sub-cent runs read as free with two decimals, so they get four. */
export const formatCost = (usd) => {
  const n = Number(usd) || 0;
  return n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`;
};

/** The words a finished job leaves on screen when it did not succeed, or null. */
export function jobErrorOf(job) {
  if (!job || job.status === 'succeeded') return null;
  return job.error || `The review job ended as ${job.status}.`;
}

/** Where Claude's prepaid credit is shown and topped up. */
export const CLAUDE_BILLING_URL = 'https://platform.claude.com/spending/billing';

/**
 * Whether a failed review stopped because the prepaid AI credit was used up.
 * The server names the Claude billing page in that sentence. A review stored
 * before December 2026, when Google did this work, carries `HTTP_402`.
 */
export function isOutOfCredit(message) {
  const text = String(message || '');
  if (/\bHTTP_402\b/.test(text)) return true;
  // The whole address must match, without the punctuation around it.
  return text
    .split(/[\s()]+/)
    .some((word) => word.replace(/[.,;:!?]+$/, '') === CLAUDE_BILLING_URL);
}
