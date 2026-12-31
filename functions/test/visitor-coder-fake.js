/**
 * A Coder for the visitor session tests (ADR 0065), with the parts of it the
 * broker uses: two visitor accounts with a token each, their workspaces, and
 * their keys. It behaves as Coder v2.40.4's source says: a token sees its own
 * account and nothing else (another account's thing is a 404), a delete of a
 * workspace is a build that finishes later (`finishDeletes`), a deleted
 * workspace answers 410 by its id and 404 by its name, and a key's record shows
 * the limits it was made with.
 *
 * `script[step]` replaces the answers of one step, in order, the last one
 * repeating: a status, `'timeout'`, `'network'`, a body to answer 200 with, or
 * `undefined` for the usual behaviour. `calls` is every Coder call as
 * "METHOD path", `onCall` runs before each one is answered, and `siteverify`
 * answers Cloudflare's check. `now` is this Coder's clock, which only sets when a
 * key ends; without it keys end long ago, which no limit objects to.
 */
import { vi } from 'vitest';
import { coderId } from './coder-ids.js';

export const CODER_BASE = 'https://coder.lab.hybridcloudworks.com';
export const PLACE_TOKENS = Object.freeze(['broker-token', 'broker-token-2']);
export const PLACES = Object.freeze([
  { account: 'hcw-visitor-1', token: PLACE_TOKENS[0] },
  { account: 'hcw-visitor-2', token: PLACE_TOKENS[1] },
]);
/** What `readBrokerConfig` answers for that Coder. */
export const CODER_CONFIG = Object.freeze({ base: CODER_BASE, max: 5, places: PLACES });
/** The id of the account of a slot. */
export const accountId = (slot) => coderId(`account-${slot}`);

const HUMAN = Object.freeze({ success: true, hostname: 'hybridcloudworks.com', action: 'visitor-session' });

const answer = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => 'Coder text that names a user and the database host',
});

const timedOut = () => Object.assign(new Error('timed out'), { name: 'TimeoutError' });

/** Is this address on that Coder? */
const isCoder = (url) => new URL(String(url)).origin === CODER_BASE;

/** The step a call is, by its method and path; `other` for one the broker has no reason to make. */
const STEPS = [
  ['me', 'GET', /^\/api\/v2\/users\/me$/],
  ['list', 'GET', /^\/api\/v2\/workspaces$/],
  ['templates', 'GET', /^\/api\/v2\/templates$/],
  ['organizations', 'GET', /^\/api\/v2\/organizations$/],
  ['create', 'POST', /^\/api\/v2\/organizations\/[^/]+\/members\/([^/]+)\/workspaces$/],
  ['key', 'POST', /^\/api\/v2\/users\/me\/keys\/tokens$/],
  ['keyByName', 'GET', /^\/api\/v2\/users\/me\/keys\/tokens\/([^/]+)$/],
  ['keyRead', 'GET', /^\/api\/v2\/users\/me\/keys\/([^/]+)$/],
  ['keyDelete', 'DELETE', /^\/api\/v2\/users\/me\/keys\/([^/]+)$/],
  ['workspaceByName', 'GET', /^\/api\/v2\/users\/me\/workspace\/([^/]+)$/],
  ['workspaceRead', 'GET', /^\/api\/v2\/workspaces\/([^/]+)$/],
  ['workspaceDelete', 'POST', /^\/api\/v2\/workspaces\/([^/]+)\/builds$/],
];

function stepOf(method, path) {
  for (const [step, verb, shape] of STEPS) {
    const found = verb === method && shape.exec(path);
    if (found) return { step, target: found[1] && decodeURIComponent(found[1]) };
  }
  return { step: 'other' };
}

export function fakeCoder({ script = {}, siteverify = HUMAN, onCall = null, now = () => 0 } = {}) {
  const queues = Object.fromEntries(Object.entries(script).map(([step, answers]) => [step, [...answers]]));
  const workspaces = new Map();
  const keys = new Map();
  let made = 0;

  const seed = (id, overrides = {}) =>
    workspaces.set(id, {
      id,
      name: 'lab-lzb',
      owner_name: PLACES[0].account,
      latest_build: { transition: 'start', status: 'running' },
      ...overrides,
    });
  const seedKey = (id, overrides = {}) => keys.set(id, { id, token_name: `visitor-${id}`, owner: PLACES[0].account, ...overrides });

  const usual = {
    me: ({ account, slot }) => answer(200, { id: accountId(slot), username: account, roles: [], login_type: 'github' }),
    list: ({ account }) => {
      const own = [...workspaces.values()].filter((w) => w.owner_name === account && !w.deleted);
      return answer(200, { count: own.length, workspaces: own });
    },
    templates: () => answer(200, [{ id: 'tmpl-1', name: 'hcw-lab' }]),
    organizations: () => answer(200, [{ id: 'org-1' }]),
    create: ({ account, body }) => {
      made += 1;
      const id = coderId(`ws-${made}`);
      seed(id, { name: body.name, owner_name: account });
      return answer(201, workspaces.get(id));
    },
    key: ({ account, body }) => {
      const id = `Key${String(keys.size + 1).padStart(7, '0')}`;
      keys.set(id, {
        id,
        owner: account,
        token_name: body.token_name,
        scopes: body.scopes,
        allow_list: body.allow_list,
        expires_at: new Date(now() + body.lifetime / 1e6).toISOString(),
      });
      return answer(201, { key: `${id}-${'s'.repeat(22)}` });
    },
    keyByName: ({ account, target }) => {
      const found = [...keys.values()].find((k) => k.token_name === target && k.owner === account);
      return found ? answer(200, found) : answer(404);
    },
    keyRead: ({ account, target }) => (keys.get(target)?.owner === account ? answer(200, keys.get(target)) : answer(404)),
    keyDelete: ({ account, target }) => {
      if (keys.get(target)?.owner !== account) return answer(404);
      keys.delete(target);
      return answer(204);
    },
    workspaceByName: ({ account, target }) => {
      const found = [...workspaces.values()].find((w) => w.name === target && w.owner_name === account && !w.deleted);
      return found ? answer(200, found) : answer(404);
    },
    workspaceRead: ({ account, target }) => {
      const found = workspaces.get(target);
      if (found?.owner_name !== account) return answer(404);
      return found.deleted ? answer(410) : answer(200, found);
    },
    workspaceDelete: ({ account, target }) => {
      const found = workspaces.get(target);
      if (found?.owner_name !== account) return answer(404);
      found.latest_build = { transition: 'delete', status: 'deleting' };
      return answer(201);
    },
    other: () => answer(500),
  };

  function scripted(step) {
    const queue = queues[step];
    if (!queue) return undefined;
    return queue.length > 1 ? queue.shift() : queue[0];
  }

  function play(next, call) {
    if (next === undefined) return usual[call.step](call);
    if (next === 'timeout') throw timedOut();
    if (next === 'network') throw new TypeError('fetch failed');
    return typeof next === 'number' ? answer(next) : answer(200, next);
  }

  const fetchImpl = vi.fn(async (url, init) => {
    const target = new URL(String(url));
    if (target.host === 'challenges.cloudflare.com') return answer(200, siteverify);
    const method = init?.method ?? 'GET';
    const slot = PLACE_TOKENS.indexOf(init?.headers?.Authorization?.replace('Bearer ', ''));
    const found = stepOf(method, target.pathname);
    await onCall?.(found.step, fetchImpl);
    if (slot === -1) return answer(401);
    return play(scripted(found.step), {
      ...found,
      slot,
      account: PLACES[slot].account,
      body: init?.body ? JSON.parse(init.body) : undefined,
    });
  });

  return Object.assign(fetchImpl, {
    workspaces,
    keys,
    seed,
    seedKey,
    /** Every Coder call so far, as "METHOD path". */
    calls: () =>
      fetchImpl.mock.calls
        .filter(([url]) => isCoder(url))
        .map(([url, init]) => `${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`),
    /** The steps of those calls, in order. */
    steps: () =>
      fetchImpl.mock.calls
        .filter(([url]) => isCoder(url))
        .map(([url, init]) => stepOf(init?.method ?? 'GET', new URL(String(url)).pathname).step),
    /** The delete builds finish: every workspace being deleted is gone. With `true`, every workspace is, asked for or not. */
    finishDeletes: (all = false) => {
      for (const w of workspaces.values()) if (all || w.latest_build.transition === 'delete') w.deleted = true;
    },
    script: queues,
  });
}
