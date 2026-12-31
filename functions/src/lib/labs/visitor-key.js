/**
 * labs/visitor-key.js — the visitor's key (ADR 0065, option I;
 * visitor-session.js has the header that explains the sessions).
 *
 * The key is a Coder token of the place's account with three limits: it can
 * only open apps (`coder:application_connect`), only in the one workspace (its
 * allow list), and only until the session ends (its lifetime; Coder does not
 * extend a key of this kind). It is handed to the visitor once, in the answer to
 * the start. It is never stored, never logged and never put in an address: the
 * session's record keeps its public id, the ten characters before the dash,
 * which is what deletes it.
 *
 * Coder ignores a field it does not know, so a limit it stopped understanding
 * would give an unlimited key and no error. That is why the limits are read
 * back before the key is used.
 */
import { CODER_API_KEY_PATTERN } from './coder-api.js';
import { coderHeaders, coderJson, coderRead, coderStatusCall } from './visitor-coder.js';

/** The one thing a visitor's key may do: open apps (coderd/rbac/scopes.go at v2.40.4, ScopeApplicationConnect). */
export const VISITOR_KEY_SCOPE = 'coder:application_connect';
/** Coder writes a lifetime as a Go duration: a whole number of nanoseconds. */
const NANOSECONDS_PER_MS = 1_000_000;
/** How far Coder's clock may be from ours when the key's end is compared with the session's. */
export const KEY_EXPIRY_TOLERANCE_MS = 60 * 1000;

const KEY_ID = /^[A-Za-z0-9]{10}$/;
const KEY_NAME = /^visitor-[A-Za-z0-9-]{1,64}$/;

/** The key's name in Coder, chosen before it is made, so a key whose answer never came can be found. */
export const visitorKeyName = (sessionId) => `visitor-${sessionId}`;

const hasOnly = (list, value) => Array.isArray(list) && list.length === 1 && list[0] === value;

/** Does Coder's own record of the key carry all three limits? */
export function keyHasLimits(record, { workspaceId, expiresAtMs }) {
  const endsMs = Date.parse(record?.expires_at);
  return (
    hasOnly(record?.scopes, VISITOR_KEY_SCOPE) &&
    hasOnly(record?.allow_list, `workspace:${workspaceId}`) &&
    endsMs <= expiresAtMs + KEY_EXPIRY_TOLERANCE_MS
  );
}

/**
 * Make the visitor's key: `{ key, keyId }`, or a throw. After a throw the key
 * may exist all the same (no answer came, or its limits were not the ones asked
 * for), so the caller leaves its name for the clean-up.
 */
export async function createVisitorKey(fetchImpl, config, { sessionId, workspaceId, expiresAtMs, nowMs }) {
  const lifetimeMs = Math.floor(expiresAtMs - nowMs);
  if (!(lifetimeMs > 0)) throw new Error('The session ended before its key was made');
  const made = await coderJson(fetchImpl, config, '/api/v2/users/me/keys/tokens', {
    what: 'Failed to create the visitor key',
    body: {
      lifetime: lifetimeMs * NANOSECONDS_PER_MS,
      scopes: [VISITOR_KEY_SCOPE],
      token_name: visitorKeyName(sessionId),
      allow_list: [`workspace:${workspaceId}`],
    },
  });
  const key = made?.key;
  if (typeof key !== 'string' || !CODER_API_KEY_PATTERN.test(key)) throw new Error('Coder gave no visitor key');
  const keyId = key.split('-')[0];
  const record = await coderJson(fetchImpl, config, `/api/v2/users/me/keys/${keyId}`, {
    what: 'Failed to read the visitor key back',
  });
  if (!keyHasLimits(record, { workspaceId, expiresAtMs })) throw new Error('The visitor key does not carry its limits');
  return { key, keyId };
}

/** Find a key by the name it was given: `{ id }`, `{ missing: true }`, or `{ kind }` when Coder did not say. */
export async function findVisitorKey(fetchImpl, config, keyName) {
  if (typeof keyName !== 'string' || !KEY_NAME.test(keyName)) return { kind: 'lookup invalid name' };
  const read = await coderRead(fetchImpl, config, `/api/v2/users/me/keys/tokens/${encodeURIComponent(keyName)}`, 'lookup');
  if (read.missing) return { missing: true };
  if (!read.found) return { kind: read.kind };
  const ours = read.found.token_name === keyName && KEY_ID.test(read.found.id);
  return ours ? { id: read.found.id } : { kind: 'lookup mismatch' };
}

/** Delete a key by its public id: `ok`, `gone` (404), or why not. From then on Coder refuses every new request with it. */
export function deleteKeyCall(fetchImpl, config, keyId) {
  if (typeof keyId !== 'string' || !KEY_ID.test(keyId)) return Promise.resolve({ kind: 'invalid id' });
  return coderStatusCall(fetchImpl, config, `${config.base}/api/v2/users/me/keys/${keyId}`, {
    method: 'DELETE',
    headers: coderHeaders(config),
  });
}
