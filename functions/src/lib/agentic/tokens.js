/**
 * agentic/tokens.js — the worker token, the pure half (ADR 0052, section 5).
 * Nothing here does I/O.
 *
 * The worker is the small program on the owner's computer that takes Agentic
 * AI jobs from the site. It signs in with one token per worker computer:
 * `hcwaw_` followed by 32 random bytes in base64url (43 characters). A
 * super_admin makes it on the Agentic AI card, which shows it once; the site
 * keeps only its SHA-256, as the id of one record in `admin_config`:
 *
 *   { id: 'agentic-worker-token-<sha256 hex>', configScope, kind, workerId,
 *     hash, createdAt, expiresAt, createdBy }
 *
 * So a token is found with one point read of its own hash, and the stored
 * hash is still compared in constant time before it is believed. A lost
 * token is replaced, never recovered. The token is not an agent key: it is
 * no row of agent-keys.js, has no switches and opens only the four worker
 * routes. Its value is never logged, stored or shown again.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

export const TOKEN_PREFIX = 'hcwaw_';
export const TOKEN_RANDOM_BYTES = 32;
/** 32 bytes in base64url without padding. */
export const TOKEN_RANDOM_CHARS = 43;
export const TOKEN_LIFETIME_DAYS = 180;
export const RATE_LIMIT_PER_MIN = 30;
export const TOKEN_RECORD_PREFIX = 'agentic-worker-token-';
export const WORKER_STATUS_PREFIX = 'agentic-worker-';
/** What a worker status document carries in `kind`, so a list query cannot mistake a token record for it. */
export const WORKER_STATUS_KIND = 'agentic-worker-status';
/**
 * What a token record carries in `kind`. A list of token records filters on
 * it as well as on the id prefix: a worker named `token-…` would otherwise
 * have a status document id (`agentic-worker-token-…`) that starts with the
 * token prefix. Such names are refused too (isWorkerId).
 */
export const TOKEN_RECORD_KIND = 'agentic-worker-token';
/** A worker name may not start with this, so its status id never looks like a token record's. */
const RESERVED_WORKER_PREFIX = 'token-';

/** A worker's name: short, plain, and safe in a document id. */
export const WORKER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

const TOKEN_SHAPE = new RegExp(`^${TOKEN_PREFIX}[A-Za-z0-9_-]{${TOKEN_RANDOM_CHARS}}$`);

/** A new token. Shown once, then only its hash is kept. */
export function generateWorkerToken(random = randomBytes) {
  return `${TOKEN_PREFIX}${random(TOKEN_RANDOM_BYTES).toString('base64url')}`;
}

/** The token's SHA-256, in hex. */
export function hashWorkerToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

/** Shaped like a token this site makes: the prefix and exactly 43 base64url characters. */
export function looksLikeWorkerToken(value) {
  return typeof value === 'string' && TOKEN_SHAPE.test(value);
}

/** The record id a token is found under. */
export const tokenRecordId = (hash) => `${TOKEN_RECORD_PREFIX}${hash}`;

/** A worker's status document id. */
export const workerStatusId = (workerId) => `${WORKER_STATUS_PREFIX}${workerId}`;

/** True for a usable worker name: the pattern, and not starting with `token-`. */
export const isWorkerId = (value) =>
  typeof value === 'string' && WORKER_ID_PATTERN.test(value) && !value.startsWith(RESERVED_WORKER_PREFIX);

/**
 * The token a request presents: only `Authorization: Bearer <token>`. No
 * other header, no cookie and no query string is read.
 */
export function workerTokenFrom(request) {
  const header = request?.headers?.get?.('authorization');
  if (typeof header !== 'string') return null;
  const match = /^Bearer[ ]+(\S+)$/.exec(header.trim());
  return match ? match[1] : null;
}

/** Does the presented token hash to the stored hash? Compared in constant time. */
export function workerHashMatches(token, storedHash) {
  if (typeof storedHash !== 'string' || !/^[0-9a-f]{64}$/.test(storedHash)) return false;
  const presented = Buffer.from(hashWorkerToken(token), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return presented.length === stored.length && timingSafeEqual(presented, stored);
}

/** The record a Make or Replace writes. Only the hash of the token is kept. */
export function buildTokenRecord({ token, workerId, actor, now = () => new Date() }) {
  const hash = hashWorkerToken(token);
  const made = now();
  return {
    id: tokenRecordId(hash),
    configScope: ADMIN_CONFIG_PARTITION,
    kind: TOKEN_RECORD_KIND,
    workerId,
    hash,
    createdAt: made.toISOString(),
    expiresAt: new Date(made.getTime() + TOKEN_LIFETIME_DAYS * 86_400_000).toISOString(),
    createdBy: actor || null,
  };
}

/** True once the record's expiry has passed, or when it has none that reads as a date. */
export function isExpired(record, nowMs) {
  const expires = Date.parse(record?.expiresAt || '');
  return !Number.isFinite(expires) || nowMs >= expires;
}

/** What the card may show of a token record: never its hash or id. */
export function presentTokenRecord(record) {
  return {
    workerId: record.workerId,
    createdAt: record.createdAt || null,
    expiresAt: record.expiresAt || null,
  };
}

/** The rate-limit counter's key for this worker and this minute. */
export function workerQuotaKey(nowMs, workerId) {
  return `agentic-worker:${workerId}:${Math.floor(nowMs / 60_000)}`;
}

/** Seconds until the next minute starts, for Retry-After (at least 1). */
export function secondsToNextMinute(nowMs) {
  return Math.max(1, Math.ceil((60_000 - (nowMs % 60_000)) / 1000));
}
