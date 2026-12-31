/**
 * What the visitor session tests share: two callers as Cloudflare sends them,
 * the real client identity helper, a Cosmos-like store that runs the module's
 * own SQL, and the settings that open the routes. visitor-coder-fake.js is
 * the Coder behind them.
 */
import { vi } from 'vitest';
import { createClientIdentity } from '../src/lib/auth/client-identity.js';
import { createVisitorSessionHandlers } from '../src/lib/labs/visitor-session.js';
import { coderId, coderKeyId } from './coder-ids.js';
import { runCosmosQuery } from './cosmos-predicate.js';
import { memoryStore } from './memory-store.js';
import { CODER_BASE, PLACE_TOKENS } from './visitor-coder-fake.js';

export const ALICE = '203.0.113.10';
export const BOB = '203.0.113.20';
const SITE = 'https://hybridcloudworks.com';
const ORIGIN_SECRET = 'test-origin-secret';
const identity = () =>
  createClientIdentity({ originSecret: ORIGIN_SECRET, ipSalt: 'test-ip-salt', allowUnverifiedOrigin: false });

export const fromCaller = (ip, extra = {}) =>
  new Headers({ 'x-hcw-origin-secret': ORIGIN_SECRET, 'cf-connecting-ip': ip, ...extra });
/** The key a caller's sessions and daily quota are filed under. */
export const keyOf = (ip) => identity().anonymousKey({ headers: fromCaller(ip) }).key;

/** The settings that open the routes, with a token for both places. */
export function openTheDoor() {
  vi.stubEnv('LABS_VISITOR_SESSIONS_ENABLED', 'true');
  vi.stubEnv('TURNSTILE_SECRET_KEY', 'turnstile-secret');
  vi.stubEnv('CODER_URL', CODER_BASE);
  vi.stubEnv('CODER_BROKER_TOKEN', PLACE_TOKENS[0]);
  vi.stubEnv('CODER_BROKER_TOKEN_2', PLACE_TOKENS[1]);
  vi.stubEnv('LABS_VISITOR_MAX_CONCURRENT', '2');
}

/** A Cosmos-like store holding these session records, with the daily cap's conditional increment. */
export function visitorStore(records = []) {
  const store = memoryStore(Object.fromEntries(records.map((r) => [`lab_jobs/${r.id}`, r])), { query: runCosmosQuery });
  store.incrementIf = vi.fn(async (container, id, { conditionValues, value }) => {
    const doc = store.docs.get(`${container}/${id}`);
    if (!doc) throw Object.assign(new Error('NotFound'), { code: 404 });
    if ((doc.count || 0) >= conditionValues.limit) throw Object.assign(new Error('PreconditionFailed'), { code: 412 });
    doc.count = (doc.count || 0) + value;
    return doc;
  });
  return store;
}

/** Every session record in the store. */
export const jobDocs = (store) =>
  [...store.docs.entries()].filter(([path]) => path.startsWith('lab_jobs/')).map(([, doc]) => doc);

/** The daily starts a visitor has used: what the counter took, less the refunds written for it. */
export function usedStarts(store) {
  const docs = [...store.docs.values()];
  const taken = docs.filter((d) => d.kind === 'visitor_session_daily').reduce((sum, d) => sum + d.count, 0);
  return taken - docs.filter((d) => d.kind === 'visitor_refund').length;
}

/** A session that has been started, in the first place unless told otherwise. */
export const activeSession = (id, expiresAt, overrides = {}) => ({
  id,
  type: 'visitor-session',
  status: 'active',
  clientHash: keyOf(ALICE),
  labId: 'landing-zone-builder-output',
  slot: 0,
  keyId: coderKeyId(id),
  workspaceId: coderId(`ws-${id}`),
  workspaceName: 'lab-lzb',
  accessUrl: 'https://code-server--lab-lzb--hcw-visitor-1.coder.lab.hybridcloudworks.com/',
  expiresAt,
  ttl: 7200,
  ...overrides,
});

export const handlersFor = (deps) => createVisitorSessionHandlers({ identity: identity(), ...deps });

/** The three requests of a visitor, by address. */
export const start = (handlers, ip = ALICE, context = undefined) =>
  handlers.startSession(
    {
      headers: fromCaller(ip, { origin: SITE }),
      json: async () => ({ labId: 'landing-zone-builder-output', turnstileToken: 'turnstile-token-sample' }),
    },
    context
  );
export const stop = (handlers, id, ip = ALICE, context = undefined) =>
  handlers.stopSession({ url: `https://api.example.com/x?sessionId=${id}`, headers: fromCaller(ip) }, context);
export const status = (handlers, ip = ALICE) => handlers.getStatus({ headers: fromCaller(ip) });
export const parsed = (res) => ({ status: res.status, body: JSON.parse(res.body) });
