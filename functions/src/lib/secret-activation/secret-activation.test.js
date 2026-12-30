/**
 * "Activate now" (ADR 0059), end to end over a fake database, vault and
 * provider: what each outcome changes, what it never changes, how the other
 * workers follow, and that switching it off gives back the old behaviour.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAdminSecretHandlers } from '../admin-secrets.js';
import { recordKeySaved } from '../key-history.js';
import { SECRET_CATALOG } from '../secret-catalog.js';
import { checkFor, checkedWith } from './checks.js';
import { activationFacts, createActivationHandlers } from './handlers.js';
import { RUN_LOCK_MS } from './settle.js';
import { NOT_ACTIVATABLE, readActivationSwitch } from './store.js';
import { createVaultReader } from './vault-reader.js';
import { ACTIVE_PIN_MS, FIRST_SYNC_MS, SYNC_EVERY_MS, createWorkerKeys } from './worker.js';

const STARTED = Date.parse('2026-12-30T10:00:00.000Z');
const OLD = 'old-resend-key-000000';
const NEW = 'new-resend-key-111111';
const BAD = 'bad-resend-key-222222';
const VALUES = [OLD, NEW, BAD];

/** Cosmos with real ETag semantics for `admin_config`, and audit rows kept aside. */
function buildStore() {
  const docs = new Map();
  const audit = [];
  let etag = 0;
  const put = (doc) => docs.set(doc.id, structuredClone({ ...doc, _etag: `"e${++etag}"` }));
  return {
    audit,
    docs,
    readDoc: vi.fn(async (_c, id) => structuredClone(docs.get(id) ?? null)),
    createDoc: vi.fn(async (_c, doc) => {
      if (docs.has(doc.id)) throw Object.assign(new Error('conflict'), { code: 409 });
      put(doc);
    }),
    replaceDocIfMatch: vi.fn(async (_c, doc) => {
      if (docs.get(doc.id)?._etag !== doc._etag) throw Object.assign(new Error('precondition failed'), { code: 412 });
      put(doc);
    }),
    upsertDoc: vi.fn(async (container, doc) => {
      if (container !== 'admin_audit_logs') throw new Error('only audit rows may be written blind');
      audit.push(doc);
    }),
  };
}

/** A vault: every write is a new version, as Key Vault does it. */
function buildVault(initial = {}) {
  const secrets = new Map(Object.entries(initial).map(([name, values]) => [name, [...values]]));
  const versions = (name) => secrets.get(name) ?? [];
  return {
    set: async (name, value) => {
      secrets.set(name, [...versions(name), value]);
      return { version: `v${versions(name).length}` };
    },
    snapshot: () => JSON.stringify([...secrets]),
    reader: {
      read: vi.fn(async (name, version = null) => {
        const all = versions(name);
        const at = version ? Number(version.slice(1)) : all.length;
        if (!all[at - 1]) throw Object.assign(new Error('HTTP 404'), { status: 404 });
        return { value: all[at - 1], version: `v${at}` };
      }),
      olderVersions: vi.fn(async (_name, version) =>
        Array.from({ length: Number(version.slice(1)) - 1 }, (_, at) => `v${at + 1}`).reverse()),
    },
  };
}

const request = (body) => ({ json: async () => body });

function buildSite({ vault: initial = { 'RESEND-API-KEY': [OLD] }, env: firstEnv = { RESEND_API_KEY: OLD } } = {}) {
  const store = buildStore();
  const vault = buildVault(initial);
  const clock = { ms: STARTED + 60_000 };
  const now = () => new Date(clock.ms).toISOString();
  const accepted = new Set([OLD, NEW]);
  // The provider: Resend's own read, judged by the bearer key it was sent.
  const provider = vi.fn(async (_url, init) => {
    const key = init.headers.Authorization.replace('Bearer ', '');
    return new Response(JSON.stringify({ message: `echo ${key}` }), { status: accepted.has(key) ? 200 : 401 });
  });
  const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner-1' }, error: null })) };
  let ids = 0;
  /** One running copy of the server, with its own environment. */
  const startWorker = (env, startedAt = STARTED) => {
    const worker = createWorkerKeys({ store, env, reader: vault.reader, nowMs: () => clock.ms });
    const activation = createActivationHandlers({
      guard, store, env, fetch: (...args) => provider(...args), reader: vault.reader, worker, now,
      startedAt: () => startedAt, uuid: () => `run-${++ids}`,
    });
    const keys = createAdminSecretHandlers({
      guard, store, env, now, startedAt,
      vault: { setVaultSecret: vault.set, refreshKeyVaultReferences: async () => ({ refreshed: true, reason: null }) },
      log: {},
      recordSaved: recordKeySaved(store),
      activation: { readSwitch: () => readActivationSwitch(store), worker, facts: activationFacts },
    });
    return {
      env, worker,
      activate: async (secret = 'RESEND-API-KEY') => {
        clock.ms += 1000;
        return activation.activate(request({ secret }), {});
      },
      turn: (enabled) => activation.setSwitch(request({ enabled }), {}),
      save: async (value, secret = 'RESEND-API-KEY') => {
        clock.ms += 1000;
        return keys.putSecret(request({ secret, value }), {});
      },
      status: async () => (await keys.getSecretStatus(request(), {})).jsonBody,
      row: async (secret = 'RESEND-API-KEY') =>
        (await keys.getSecretStatus(request(), {})).jsonBody.secrets.find((item) => item.secret === secret),
    };
  };
  return { store, vault, clock, provider, accepted, guard, startWorker, one: startWorker({ ...firstEnv }) };
}

let site;
let one;
beforeEach(() => {
  site = buildSite();
  one = site.one;
});

describe('the switch', () => {
  it('is off until it is turned on, and refuses to activate while it is off', async () => {
    await one.save(NEW);
    const answer = await one.activate();
    expect(answer.status).toBe(409);
    expect(answer.jsonBody.code).toBe('ACTIVATION_OFF');
    expect(site.vault.reader.read).not.toHaveBeenCalled();
    expect(site.provider).not.toHaveBeenCalled();
    expect(one.env.RESEND_API_KEY).toBe(OLD);
  });

  it('takes only true or false, and records who changed it', async () => {
    expect((await one.turn('yes')).status).toBe(400);
    expect((await one.turn(true)).jsonBody.activation.enabled).toBe(true);
    expect(site.store.audit.at(-1)).toMatchObject({
      action: 'secret_activation_switch', userId: 'owner-1', before: { enabled: false }, after: { enabled: true },
    });
  });

  it('asks for super_admin on both routes and stops there without it', async () => {
    site.guard.requireRole.mockResolvedValue({ error: { status: 403 } });
    expect((await one.activate()).status).toBe(403);
    expect((await one.turn(true)).status).toBe(403);
    expect(site.guard.requireRole.mock.calls.every(([, role]) => role === 'super_admin')).toBe(true);
    expect(site.store.docs.size).toBe(0);
  });
});

describe('a key the service accepts', () => {
  beforeEach(async () => {
    await one.turn(true);
    await one.save(NEW);
  });

  it('goes from waiting to live without a restart', async () => {
    expect((await one.row()).state).toBe('pending');
    const { status, jsonBody } = await one.activate();
    expect(status).toBe(200);
    expect(jsonBody).toMatchObject({ activated: true, result: 'active', secret: { state: 'live' } });
    expect(jsonBody.message).toBe('Resend accepted the key. In use now.');
    expect(one.env.RESEND_API_KEY).toBe(NEW);
    expect((await one.row()).state).toBe('live');
  });

  it('is asked about once however often the button is pressed', async () => {
    await one.activate();
    const again = await one.activate();
    expect(again.jsonBody).toMatchObject({ activated: true, result: 'active' });
    expect(site.provider).toHaveBeenCalledTimes(1);
  });

  it('refuses a second press while the first is still running', async () => {
    let release;
    site.provider.mockImplementationOnce(() => new Promise((done) => (release = () => done(new Response('{}', { status: 200 })))));
    const first = one.activate();
    await vi.waitFor(() => expect(site.provider).toHaveBeenCalledTimes(1));
    const second = await one.activate();
    expect(second.jsonBody.code).toBe('ALREADY_RUNNING');
    release();
    expect((await first).jsonBody.activated).toBe(true);
    expect(site.provider).toHaveBeenCalledTimes(1);
  });

  it('does not stay blocked by a run that died', async () => {
    const doc = site.store.docs.get('secret_state');
    doc.secrets['RESEND-API-KEY'].activationRun = { id: 'dead', at: new Date(site.clock.ms).toISOString() };
    expect((await one.activate()).jsonBody.code).toBe('ALREADY_RUNNING');
    site.clock.ms += RUN_LOCK_MS;
    expect((await one.activate()).jsonBody.activated).toBe(true);
  });

  it('reaches every other worker, which then stops asking the vault', async () => {
    const two = site.startWorker({ RESEND_API_KEY: OLD });
    await one.activate();
    site.vault.reader.read.mockClear();
    // Its first piece of work already has the key: the look is waited for.
    await two.worker.beforeWork();
    expect(two.env.RESEND_API_KEY).toBe(NEW);
    expect(site.vault.reader.read).toHaveBeenCalledTimes(1);
    await two.worker.sync();
    expect(site.vault.reader.read).toHaveBeenCalledTimes(1);
    expect((await two.row()).state).toBe('live');
  });

  it('stops being handed out once the platform has it everywhere', async () => {
    await one.activate();
    site.clock.ms += ACTIVE_PIN_MS;
    const later = site.startWorker({ RESEND_API_KEY: 'given-by-the-platform' });
    await later.worker.sync();
    expect(later.env.RESEND_API_KEY).toBe('given-by-the-platform');
  });

  it('waits again when another key is saved over it', async () => {
    await one.activate();
    await one.save(OLD);
    expect((await one.row()).state).toBe('pending');
    const two = site.startWorker({ RESEND_API_KEY: OLD });
    await two.worker.sync();
    expect(two.env.RESEND_API_KEY).toBe(OLD);
  });
});

describe('a key the service refuses', () => {
  beforeEach(async () => {
    await one.turn(true);
    await one.save(BAD);
  });

  it('leaves the working key in use, says so, and says what to do', async () => {
    const before = site.vault.snapshot();
    const { status, jsonBody } = await one.activate();
    expect(status).toBe(200);
    expect(jsonBody).toMatchObject({ activated: false, result: 'rejected', secret: { state: 'failing', lastFailStatus: 401 } });
    expect(jsonBody.message).toMatch(/Resend answered HTTP 401.*goes on using an earlier key, which still works.*Paste a correct key/s);
    expect(one.env.RESEND_API_KEY).toBe(OLD);
    expect(site.vault.snapshot()).toBe(before);
  });

  it('keeps the last working key even in a server that starts later with the bad one', async () => {
    await one.activate();
    const later = site.startWorker({ RESEND_API_KEY: BAD }, site.clock.ms + 5000);
    site.clock.ms += ACTIVE_PIN_MS * 3;
    await later.worker.sync();
    expect(later.env.RESEND_API_KEY).toBe(OLD);
    expect((await later.row()).state).toBe('failing');
  });

  it('holds nothing when the previous key is refused too, and touches no worker', async () => {
    site.accepted.delete(OLD);
    const { jsonBody } = await one.activate();
    expect(jsonBody.result).toBe('rejected');
    expect(jsonBody.secret.activation.last.held).toBe(false);
    expect(one.env.RESEND_API_KEY).toBe(OLD);
    expect(site.store.docs.get('secret_state').secrets['RESEND-API-KEY'].activation.version).toBeNull();
  });

  it('is put right by saving a good key and activating that', async () => {
    await one.activate();
    await one.save(NEW);
    expect((await one.activate()).jsonBody.secret.state).toBe('live');
    expect(one.env.RESEND_API_KEY).toBe(NEW);
  });
});

describe('no verdict', () => {
  beforeEach(async () => {
    await one.turn(true);
    await one.save(NEW);
  });

  it.each([429, 503])('changes nothing on HTTP %i', async (code) => {
    site.provider.mockResolvedValue(new Response('{}', { status: code }));
    const { jsonBody } = await one.activate();
    expect(jsonBody).toMatchObject({ activated: false, result: 'unreachable', secret: { state: 'pending', lastFailAt: null } });
    expect(jsonBody.message).toMatch(/Nothing was changed/);
    expect(one.env.RESEND_API_KEY).toBe(OLD);
  });

  it('can be tried again at once', async () => {
    site.provider.mockRejectedValueOnce(Object.assign(new Error('x'), { cause: { code: 'ETIMEDOUT' } }));
    expect((await one.activate()).jsonBody.message).toMatch(/ETIMEDOUT/);
    expect((await one.activate()).jsonBody.activated).toBe(true);
  });

  it('does not undo a refusal, or the key held for it', async () => {
    await one.save(BAD);
    await one.activate();
    site.provider.mockResolvedValue(new Response('{}', { status: 503 }));
    await one.activate();
    // The version before BAD, still held after the attempt that learned nothing.
    expect(site.store.docs.get('secret_state').secrets['RESEND-API-KEY'].activation)
      .toMatchObject({ result: 'rejected', version: 'v2', held: true });
  });

  it('says so when Key Vault has nothing, or cannot be read', async () => {
    expect((await one.activate('LINKIE-API-KEY')).jsonBody.message).toMatch(/no saved value/);
    site.vault.reader.read.mockRejectedValue(Object.assign(new Error('secret text'), { status: 403 }));
    const { jsonBody } = await one.activate();
    expect(jsonBody.message).toBe('The saved key could not be read from Key Vault (HTTP_403).');
  });

  it('uses nothing that could not be recorded', async () => {
    const replace = site.store.replaceDocIfMatch.getMockImplementation();
    let writes = 0;
    site.store.replaceDocIfMatch.mockImplementation(async (...args) => {
      if (++writes > 1) throw Object.assign(new Error('down'), { code: 503 });
      return replace(...args);
    });
    expect((await one.activate()).jsonBody.code).toBe('NOT_RECORDED');
    expect(one.env.RESEND_API_KEY).toBe(OLD);
  });
});

describe('a pair that is checked together', () => {
  const ID = 'PODBEAN-CLIENT-ID';
  const SECRET = 'PODBEAN-CLIENT-SECRET';

  beforeEach(async () => {
    site = buildSite({
      vault: { [ID]: ['old-id-0000000'], [SECRET]: ['old-secret-000'] },
      env: { PODBEAN_CLIENT_ID: 'old-id-0000000', PODBEAN_CLIENT_SECRET: 'old-secret-000' },
    });
    one = site.one;
    const good = new Set(['old-id-0000000:old-secret-000', 'new-id-1111111:new-secret-111']);
    site.provider.mockImplementation(async (url, init) => {
      if (init.method !== 'POST') return new Response('{}', { status: 200 });
      const pair = Buffer.from(init.headers.Authorization.slice(6), 'base64').toString();
      return good.has(pair)
        ? new Response('{"access_token":"minted-token-1"}', { status: 200 })
        : new Response('{"error":"invalid_client"}', { status: 400 });
    });
    await one.turn(true);
  });

  it('activates both when both are waiting', async () => {
    await one.save('new-id-1111111', ID);
    await one.save('new-secret-111', SECRET);
    expect((await one.activate(ID)).jsonBody.activated).toBe(true);
    expect(one.env).toMatchObject({ PODBEAN_CLIENT_ID: 'new-id-1111111', PODBEAN_CLIENT_SECRET: 'new-secret-111' });
    expect((await one.row(SECRET)).state).toBe('live');
  });

  it('recovers when the first half was tried on its own', async () => {
    await one.save('new-id-1111111', ID);
    const early = await one.activate(ID);
    expect(early.jsonBody.message).toMatch(/if you are replacing both, save both, then activate/);
    expect(one.env.PODBEAN_CLIENT_ID).toBe('old-id-0000000');
    await one.save('new-secret-111', SECRET);
    expect((await one.activate(SECRET)).jsonBody.activated).toBe(true);
    expect(one.env.PODBEAN_CLIENT_ID).toBe('new-id-1111111');
    expect((await one.row(ID)).state).toBe('live');
  });

  const OLD_PAIR = { PODBEAN_CLIENT_ID: 'old-id-0000000', PODBEAN_CLIENT_SECRET: 'old-secret-000' };
  const NEW_PAIR = { PODBEAN_CLIENT_ID: 'new-id-1111111', PODBEAN_CLIENT_SECRET: 'new-secret-111' };

  it('stays whole when the press lands on a server that started between the two saves', async () => {
    const older = site.startWorker({ ...OLD_PAIR });
    await one.save(NEW_PAIR.PODBEAN_CLIENT_ID, ID);
    site.clock.ms += 1000;
    const between = site.startWorker({ ...OLD_PAIR, PODBEAN_CLIENT_ID: NEW_PAIR.PODBEAN_CLIENT_ID }, site.clock.ms);
    await between.save(NEW_PAIR.PODBEAN_CLIENT_SECRET, SECRET);
    expect((await between.activate(SECRET)).jsonBody.activated).toBe(true);
    expect(between.env).toMatchObject(NEW_PAIR);
    await older.worker.sync();
    expect(older.env).toMatchObject(NEW_PAIR);
  });

  const activateBoth = async () => {
    await one.save(NEW_PAIR.PODBEAN_CLIENT_ID, ID);
    await one.save(NEW_PAIR.PODBEAN_CLIENT_SECRET, SECRET);
    await one.activate(ID);
  };

  it('is not taken by a server at all once one half has been saved again', async () => {
    await activateBoth();
    await one.save('another-id-222', ID);
    const idle = site.startWorker({ ...OLD_PAIR });
    await idle.worker.sync();
    expect(idle.env).toMatchObject(OLD_PAIR);
  });

  it('is not taken when only one half can be read', async () => {
    await activateBoth();
    const idle = site.startWorker({ ...OLD_PAIR });
    const read = site.vault.reader.read.getMockImplementation();
    site.vault.reader.read.mockImplementation(async (name, version) => {
      if (name === SECRET) throw new Error('down');
      return read(name, version);
    });
    await idle.worker.sync();
    expect(idle.env).toMatchObject(OLD_PAIR);
    site.vault.reader.read.mockImplementation(read);
    await idle.worker.sync();
    expect(idle.env).toMatchObject(NEW_PAIR);
  });

  it('is put in whole by a repeated press on another server', async () => {
    await activateBoth();
    const other = site.startWorker({ ...OLD_PAIR });
    expect((await other.activate(ID)).jsonBody.activated).toBe(true);
    expect(other.env).toMatchObject(NEW_PAIR);
  });

  it('leaves a good new pair alone once the other half has been saved too', async () => {
    await one.save(NEW_PAIR.PODBEAN_CLIENT_ID, ID);
    expect((await one.activate(ID)).jsonBody.secret.activation.last.held).toBe(true);
    await one.save(NEW_PAIR.PODBEAN_CLIENT_SECRET, SECRET);
    const fresh = site.startWorker({ ...NEW_PAIR }, site.clock.ms + 1);
    await fresh.worker.sync();
    expect(fresh.env).toMatchObject(NEW_PAIR);
  });

  it('throws the verdict away when the other half is saved during the check', async () => {
    await one.save(NEW_PAIR.PODBEAN_CLIENT_ID, ID);
    const judge = site.provider.getMockImplementation();
    site.provider.mockImplementationOnce(async (...args) => {
      await one.save(NEW_PAIR.PODBEAN_CLIENT_SECRET, SECRET);
      return judge(...args);
    });
    expect((await one.activate(ID)).jsonBody.code).toBe('SAVED_MEANWHILE');
    const fresh = site.startWorker({ ...NEW_PAIR }, site.clock.ms + 1);
    await fresh.worker.sync();
    expect(fresh.env).toMatchObject(NEW_PAIR);
    expect((await one.activate(ID)).jsonBody.activated).toBe(true);
  });

  it('falls back by changing only the half that is wrong', async () => {
    await one.save('bad-id-9999999', ID);
    await one.activate(ID);
    // The secret was right all along, so its row is not marked.
    expect((await one.row(SECRET)).state).toBe('live');
    const fresh = site.startWorker({ ...OLD_PAIR, PODBEAN_CLIENT_ID: 'bad-id-9999999' }, site.clock.ms + 1);
    await fresh.worker.sync();
    expect(fresh.env).toMatchObject(OLD_PAIR);
  });
});

/** What happens to a result when things moved while the service was being asked. */
describe('something changes during the check', () => {
  const during = (work) =>
    site.provider.mockImplementationOnce(async (_url, init) => {
      await work();
      const key = init.headers.Authorization.replace('Bearer ', '');
      return new Response('{}', { status: site.accepted.has(key) ? 200 : 401 });
    });
  beforeEach(() => one.turn(true));

  it.each([[BAD, NEW], [NEW, BAD]])('another value saved: the verdict is not given to it', async (first, second) => {
    await one.save(first);
    during(() => one.save(second));
    const answer = await one.activate();
    expect(answer).toMatchObject({ status: 409, jsonBody: { code: 'SAVED_MEANWHILE' } });
    expect(one.env.RESEND_API_KEY).toBe(OLD);
    expect((await one.row()).state).toBe('pending');
    expect(site.store.audit.at(-1).details).toMatchObject({ result: 'overtaken', reason: 'SAVED_MEANWHILE' });
    // Not left locked: the new value can be checked at once.
    expect((await one.activate()).jsonBody.activated).toBe(second === NEW);
  });

  it('the switch turned off: nothing is recorded or used', async () => {
    await one.save(NEW);
    during(() => one.turn(false));
    expect((await one.activate()).jsonBody.code).toBe('ACTIVATION_OFF');
    expect(one.env.RESEND_API_KEY).toBe(OLD);
    expect(site.store.docs.get('secret_state').secrets['RESEND-API-KEY'].activation).toBeUndefined();
  });

  it('a run that lost its turn writes nothing', async () => {
    await one.save(NEW);
    during(async () => {
      site.store.docs.get('secret_state').secrets['RESEND-API-KEY'].activationRun = { id: 'another', at: new Date(site.clock.ms).toISOString() };
    });
    expect((await one.activate()).jsonBody.code).toBe('ALREADY_RUNNING');
    expect(one.env.RESEND_API_KEY).toBe(OLD);
    expect(site.store.docs.get('secret_state').secrets['RESEND-API-KEY'].activationRun.id).toBe('another');
  });
});

describe('the key to fall back on', () => {
  const BAD_TOO = 'bad-resend-key-333333';
  beforeEach(() => one.turn(true));
  /** What a server ends up running when Azure started it with `given`. */
  const startedWith = async (given) => {
    const server = site.startWorker({ RESEND_API_KEY: given }, site.clock.ms + 1);
    await server.worker.sync();
    return server.env.RESEND_API_KEY;
  };
  const answers = (...statuses) => {
    for (const status of statuses) site.provider.mockResolvedValueOnce(new Response('{}', { status }));
  };

  it('is still found after two bad keys in a row', async () => {
    await one.save(BAD);
    await one.activate();
    await one.save(BAD_TOO);
    expect((await one.activate()).jsonBody.secret.activation.last.held).toBe(true);
    expect(await startedWith(BAD_TOO)).toBe(OLD);
  });

  it('is found even when the first bad key could not be judged, or the old key could not', async () => {
    await one.save(BAD);
    answers(401, 503);
    expect((await one.activate()).jsonBody.message).toMatch(/could not be checked just now/);
    expect(await startedWith(BAD)).toBe(OLD);
    await one.save(BAD_TOO);
    await one.activate();
    expect(await startedWith(BAD_TOO)).toBe(OLD);
  });

  it('is the newest that works, and never replaces a key a server runs', async () => {
    await one.save(NEW);
    await one.activate();
    const SCRIPTED = 'scripted-resend-key-1';
    await site.vault.set('RESEND-API-KEY', SCRIPTED);
    site.accepted.add(SCRIPTED).delete(NEW);
    const running = site.startWorker({ RESEND_API_KEY: SCRIPTED });
    await running.save(BAD);
    await running.activate();
    expect(running.env.RESEND_API_KEY).toBe(SCRIPTED);
    expect(await startedWith(BAD)).toBe(SCRIPTED);
    // Unproven: used in place of the refused key only.
    answers(401, 503);
    expect((await running.activate()).jsonBody.message).toMatch(/could not be checked just now/);
    expect(running.env.RESEND_API_KEY).toBe(SCRIPTED);
    expect(await startedWith('something-that-works')).toBe('something-that-works');
  });

  it('is looked for when the saved value could not even be a key', async () => {
    await site.vault.set('RESEND-API-KEY', 'x');
    expect((await one.activate()).jsonBody).toMatchObject({ result: 'rejected', secret: { activation: { last: { held: true } } } });
  });

  it.each([BAD, NEW])('gives way to a key replaced straight in Key Vault', async (judged) => {
    await one.save(judged);
    await one.activate();
    await site.vault.set('RESEND-API-KEY', 'replaced-by-a-script');
    expect(await startedWith('replaced-by-a-script')).toBe('replaced-by-a-script');
  });

  it('asks again about a key that failed since it was accepted, and no answer undoes nothing', async () => {
    await one.save(NEW);
    await one.activate();
    const record = () => site.store.docs.get('secret_state').secrets['RESEND-API-KEY'];
    record().lastFailAt = new Date(site.clock.ms + 500).toISOString();
    answers(503);
    expect((await one.activate()).jsonBody).toMatchObject({ activated: false, result: 'unreachable' });
    expect(record().activation).toMatchObject({ result: 'active', version: 'v2' });
    expect(await startedWith(OLD)).toBe(NEW);
    site.accepted.delete(NEW);
    expect((await one.activate()).jsonBody).toMatchObject({ activated: false, result: 'rejected' });
  });
});

describe('rolling back', () => {
  it('gives the old page back exactly, with nothing to restore', async () => {
    const plain = async (worker) => {
      const { secrets } = await worker.status();
      return secrets.map(({ activation: _activation, ...row }) => row);
    };
    await one.save(NEW);
    const original = await plain(one);

    await one.turn(true);
    const vaultBefore = site.vault.snapshot();
    await one.turn(false);
    expect(await plain(one)).toEqual(original);
    expect(site.vault.snapshot()).toBe(vaultBefore);

    // The original route still saves, and still waits for a restart.
    await one.save(OLD);
    expect((await one.row()).state).toBe('pending');
    const restarted = site.startWorker({ RESEND_API_KEY: OLD }, site.clock.ms + 1);
    expect((await restarted.row()).state).toBe('live');
  });

  it('keeps a key that is already in use, and gives nothing more to other workers', async () => {
    await one.turn(true);
    await one.save(NEW);
    await one.activate();
    await one.turn(false);
    expect(one.env.RESEND_API_KEY).toBe(NEW);
    const two = site.startWorker({ RESEND_API_KEY: OLD });
    await two.worker.sync();
    expect(two.env.RESEND_API_KEY).toBe(OLD);
    expect((await one.activate()).jsonBody.code).toBe('ACTIVATION_OFF');
  });

  it('shows the page even when the switch cannot be read', async () => {
    const read = site.store.readDoc.getMockImplementation();
    site.store.readDoc.mockImplementation(async (container, id) => {
      if (id === 'secret_activation') throw new Error('down');
      return read(container, id);
    });
    const body = await one.status();
    expect(body.activation).toBeUndefined();
    expect(body.secrets).toHaveLength(SECRET_CATALOG.length);
  });
});

describe('what is written down', () => {
  it('audits the request and the result, with the state before and after', async () => {
    await one.turn(true);
    await one.save(NEW);
    await one.activate();
    const [, saved, asked, finished] = site.store.audit;
    expect(saved).toMatchObject({ action: 'secret_saved', details: { secret: 'RESEND-API-KEY' } });
    expect(asked).toMatchObject({ action: 'secret_activation_requested', userId: 'owner-1', before: { state: 'pending' } });
    expect(finished).toMatchObject({
      action: 'secret_activation_finished',
      // The Change history reads the key's name from here (key-history.js).
      resource: 'secret_state:RESEND-API-KEY',
      before: { state: 'pending' },
      after: { state: 'live' },
      details: { result: 'active', checkedByService: true, attempt: asked.details.attempt },
    });
  });

  it('never holds a key: not in an answer, a record, an audit row or a log line', async () => {
    const lines = [];
    const keep = (...args) => lines.push(JSON.stringify(args));
    for (const method of ['log', 'warn', 'error', 'info']) vi.spyOn(console, method).mockImplementation(keep);
    await one.turn(true);
    const answers = [];
    for (const value of [NEW, BAD]) {
      answers.push(await one.save(value), await one.activate(), await one.status());
    }
    site.provider.mockRejectedValue(new Error(`failed for ${NEW}`));
    await one.save(NEW);
    answers.push(await one.activate());
    const everything = JSON.stringify([answers, [...site.store.docs.values()], site.store.audit, lines]);
    for (const value of VALUES) expect(everything).not.toContain(value);
    vi.restoreAllMocks();
  });
});

describe('the worker nudge', () => {
  it('reads at most once in a while, and never throws', async () => {
    const warn = vi.fn();
    site.store.readDoc.mockRejectedValue(new Error('down'));
    await Promise.all([one.worker.beforeWork({ warn }), one.worker.beforeWork({ warn })]);
    await one.worker.beforeWork({ warn });
    expect(site.store.readDoc).toHaveBeenCalledTimes(1);
    site.clock.ms += SYNC_EVERY_MS;
    await one.worker.beforeWork({ warn });
    expect(site.store.readDoc).toHaveBeenCalledTimes(2);
  });

  it('holds the first piece of work up for two seconds at most', async () => {
    vi.useFakeTimers();
    site.store.readDoc.mockImplementation(() => new Promise(() => {}));
    const done = vi.fn();
    one.worker.beforeWork().then(done);
    await vi.advanceTimersByTimeAsync(FIRST_SYNC_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
    // Once, not for each piece of work while the database still hangs.
    const next = vi.fn();
    one.worker.beforeWork().then(next);
    await vi.advanceTimersByTimeAsync(0);
    expect(next).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('which keys, and which check', () => {
  it('leaves alone the keys a running server cannot change', async () => {
    await one.turn(true);
    expect(Object.keys(NOT_ACTIVATABLE)).toEqual([
      'CF-ORIGIN-SECRET', 'CLIENT-IP-SALT',
      // Pairs nothing here can check.
      'AWS-ACCESS-KEY-ID', 'AWS-SECRET-ACCESS-KEY', 'PLAUD-EMBEDDED-CLIENT-ID', 'PLAUD-EMBEDDED-API-KEY',
    ]);
    // A half that no check covers must be on that list, or it would be used alone.
    const halves = SECRET_CATALOG.map((entry) => entry.secret).filter((name) => /-(CLIENT|ACCESS-KEY)-ID$/.test(name));
    expect(halves.filter((name) => !NOT_ACTIVATABLE[name] && !checkedWith(name).length)).toEqual([]);
    for (const name of Object.keys(NOT_ACTIVATABLE)) {
      expect((await one.activate(name)).jsonBody.code).toBe('NOT_ACTIVATABLE');
    }
    expect((await one.activate('NOT-A-KEY')).jsonBody.code).toBe('UNKNOWN_SECRET');
    expect(site.vault.reader.read).not.toHaveBeenCalled();
  });

  it('says plainly when no service can confirm a key', async () => {
    await one.turn(true);
    await one.save('speaking-intake-secret-1', 'SPEAKING-INTAKE-SECRET');
    const { jsonBody } = await one.activate('SPEAKING-INTAKE-SECRET');
    expect(jsonBody.activated).toBe(true);
    expect(jsonBody.message).toMatch(/No service can confirm this one/);
    expect(jsonBody.secret.activation.last.checked).toBe(false);
    expect(jsonBody.secret.lastOkAt).toBeNull();
  });

  it('knows which keys go together', () => {
    expect(checkedWith('PUBLER-API-KEY')).toEqual(['PUBLER-WORKSPACE-ID']);
    expect(checkedWith('RESEND-API-KEY')).toEqual([]);
    // The zone id is not a Key Vault key, so it is not a partner to save.
    expect(checkedWith('CLOUDFLARE-ADMIN-TOKEN')).toEqual([]);
    expect(checkedWith('TELEGRAM-BOT-TOKEN')).toEqual([]);
    expect(checkedWith('TELEGRAM-CHAT-ID')).toEqual(['TELEGRAM-BOT-TOKEN']);
  });

  const env = {
    GEMINI_API_KEY: 'k'.repeat(20), ANTHROPIC_API_KEY: 'k'.repeat(20), OPENAI_API_KEY: 'k'.repeat(20), NVIDIA_API_KEY: 'k'.repeat(20),
    PUBLER_API_KEY: 'k'.repeat(20), PUBLER_WORKSPACE_ID: 'w'.repeat(20), LINKIE_API_KEY: 'k'.repeat(20), ELEVENLABS_API_KEY: 'k'.repeat(20),
    GCP_BILLING_API_KEY: 'k'.repeat(20), TELEGRAM_BOT_TOKEN: '1:abcdefghijkl', TELEGRAM_CHAT_ID: '123456789012',
    CODER_URL: 'https://coder.example.test', CODER_STATUS_TOKEN: `${'a'.repeat(10)}-${'b'.repeat(22)}`, AGENT_NOTES_SITE_KEY: 'k'.repeat(48),
    TURNSTILE_SECRET_KEY: 'k'.repeat(20),
  };
  const run = (secret, status, body = {}) =>
    checkFor(secret).run({ env, fetch: async () => new Response(JSON.stringify(body), { status }) });

  it.each([
    'GEMINI-API-KEY', 'ANTHROPIC-API-KEY', 'OPENAI-API-KEY', 'NVIDIA-API-KEY', 'PUBLER-API-KEY', 'LINKIE-API-KEY',
    'ELEVENLABS-API-KEY', 'GCP-BILLING-API-KEY', 'TELEGRAM-CHAT-ID', 'CODER-STATUS-TOKEN', 'AGENT-NOTES-SITE-KEY',
  ])('%s: 401 is a refusal, and a service fault is not', async (secret) => {
    expect((await run(secret, 401)).outcome).toBe('rejected');
    expect((await run(secret, 503)).outcome).toBe('unreachable');
  });

  it.each([
    ['YOUTUBE-API-KEY', 403],
    ['COMMUNITY-DAYS-API-KEY', 403],
    ['CLOUDFLARE-ADMIN-TOKEN', 404],
    ['CLOUDFLARE-ADMIN-TOKEN', 400],
    ['RESEND-API-KEY', 404],
  ])('%s: HTTP %i is not about the key, so it is no verdict', async (secret, status) => {
    const settings = {
      ...env, YOUTUBE_API_KEY: 'k'.repeat(20), COMMUNITY_DAYS_API_KEY: 'k'.repeat(40), RESEND_API_KEY: 'k'.repeat(20),
      CLOUDFLARE_ADMIN_TOKEN: 'k'.repeat(40), CF_ZONE_ID: '0'.repeat(32),
    };
    const answer = (code) => checkFor(secret).run({ env: settings, fetch: async () => new Response('{}', { status: code }) });
    expect((await answer(status)).outcome).toBe('unreachable');
    expect((await answer(401)).outcome).toBe('rejected');
  });

  it('reads a pass from each kind of check', async () => {
    expect((await run('PUBLER-API-KEY', 200, [])).outcome).toBe('valid');
    expect((await run('LINKIE-API-KEY', 200, {})).outcome).toBe('valid');
    expect((await run('ELEVENLABS-API-KEY', 200, { character_count: 1, character_limit: 2 })).outcome).toBe('valid');
    expect((await run('AGENT-NOTES-SITE-KEY', 200, { writes: false, agents: {} })).outcome).toBe('valid');
    expect((await run('OPENAI-API-KEY', 200, { choices: [{ message: { content: 'ok' } }] })).outcome).toBe('valid');
  });

  it('tells a wrong Google key from a wrong request, though both are 400', async () => {
    expect((await run('GEMINI-API-KEY', 400, { error: { message: 'API key not valid.' } })).outcome).toBe('rejected');
    expect((await run('GEMINI-API-KEY', 400, { error: { message: 'bad thinking level' } })).outcome).toBe('unreachable');
  });

  it('judges the Turnstile secret by what Cloudflare complains about', async () => {
    const codes = (code) => run('TURNSTILE-SECRET-KEY', 200, { success: false, 'error-codes': [code] });
    expect((await codes('invalid-input-secret')).outcome).toBe('rejected');
    expect((await codes('invalid-input-response')).outcome).toBe('valid');
    expect((await codes('internal-error')).outcome).toBe('unreachable');
  });
});

describe('the vault reader', () => {
  const base = 'https://vault.example.test/';
  const build = (fetchImpl) =>
    createVaultReader({ env: { KEY_VAULT_URI: base }, fetch: fetchImpl, credential: { getToken: async () => ({ token: 't' }) } });

  it('reads only catalogue names, and quotes no body when refused', async () => {
    const fetchImpl = vi.fn(async () => new Response(`{"value":"${NEW}"}`, { status: 403 }));
    await expect(build(fetchImpl).read('SOMETHING-ELSE')).rejects.toThrow(/catalogue/);
    expect(fetchImpl).not.toHaveBeenCalled();
    const error = await build(fetchImpl).read('RESEND-API-KEY').catch((caught) => caught);
    expect(error.status).toBe(403);
    expect(error.message).not.toContain(NEW);
  });

  it('finds the version before, skipping disabled ones, and never sends its token elsewhere', async () => {
    const item = (version, created, enabled = true) => ({ id: `${base}secrets/RESEND-API-KEY/${version}`, attributes: { created, enabled } });
    const fetchImpl = vi.fn(async () =>
      Response.json({ value: [item('a', 1), item('c', 3), item('b', 2, false)], nextLink: 'https://elsewhere.test/next' }));
    expect(await build(fetchImpl).olderVersions('RESEND-API-KEY', 'c')).toEqual(['a']);
    expect(await build(fetchImpl).olderVersions('RESEND-API-KEY', 'a')).toEqual([]);
    expect(fetchImpl.mock.calls.every(([url]) => url.startsWith(base))).toBe(true);
  });

  it('is imported by the activation wiring and nothing else', () => {
    const src = resolve(import.meta.dirname, '../..');
    const users = readdirSync(src, { recursive: true })
      .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js'))
      .filter((file) => /from '[^']*vault-reader\.js'/.test(readFileSync(join(src, file), 'utf8')))
      .map((file) => file.replaceAll('\\', '/'));
    expect(users).toEqual(['lib/secret-activation/default.js']);
  });
});
