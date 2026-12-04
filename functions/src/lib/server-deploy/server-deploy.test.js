/**
 * The server deploy reminder (#1971): when server code on main has not been
 * deployed, one item on the Dashboard and one row on the reminders sheet,
 * both from serverDeployAttention, gone once a deploy of main succeeds, and
 * nothing at all when GitHub could not be read.
 *
 * The GitHub answers are shaped like the real runs and commits endpoints
 * (workflow_runs[].id / status / conclusion / head_sha /
 * head_commit.timestamp; one run by id; commits[].sha /
 * commit.committer.date). Nothing reaches the network.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  DEPLOY_WORKFLOW_URL,
  SERVER_DEPLOY_TITLE,
  SERVER_DEPLOY_WATCH_DOC_ID,
  STALE_AFTER_MS,
  serverDeployAttention,
} from './attention.js';
import {
  COMMITS_PER_READ,
  RUNS_PER_READ,
  WATCH_INTERVAL_MS,
  createServerDeployWatch,
  candidateRunIds,
  deployOf,
  pendingCommits,
} from './watch.js';
import {
  KEEP_WHILE_UNREAD_MS,
  SERVER_DEPLOY_ROW_ID,
  syncServerDeployReminders,
  unreadButRecent,
  wantedServerDeployRows,
} from './reminder-rows.js';
import { OTHER_SOURCES } from '../decision-center/sources.js';
import { REMINDER_PROVIDERS } from '../reminders/providers.js';
import { PROVIDED_ROWS, REMINDERS_CONFIG_ID, normalizeReminders } from '../reminders/settings.js';
import { createAgentHealthCheck } from '../timers/agent-health.js';

const NOW = new Date('2026-12-04T15:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const sha = (n) => String(n).padStart(40, 'a').slice(-40).replace(/[^0-9a-f]/g, 'b');

const DEPLOYED = sha(1);
const DEPLOYED_AT = '2026-12-03T10:00:00Z';

const deployRun = (over = {}) => ({
  id: 5001,
  status: 'completed',
  conclusion: 'success',
  head_sha: DEPLOYED,
  head_commit: { id: DEPLOYED, timestamp: DEPLOYED_AT },
  ...over,
});
const commit = (n, date) => ({ sha: sha(n), commit: { committer: { date } } });

/**
 * A fake fetch answering the three endpoints the watch reads: the run list,
 * one run by id, and the commits. `byId` holds what a run's own record says
 * when it differs from its row in the list (the list lags, #1564); a run
 * not in `byId` reads back as its listed row.
 */
function github({ runs = [deployRun()], byId = {}, commits = [], runsStatus = 200, commitsStatus = 200 } = {}) {
  const urls = [];
  const fetch = vi.fn(async (url) => {
    urls.push(String(url));
    const text = String(url);
    const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (/\/actions\/workflows\//.test(text)) return json({ workflow_runs: runs }, runsStatus);
    const one = text.match(/\/actions\/runs\/(\d+)$/);
    if (one) {
      const id = Number(one[1]);
      const run = byId[id] ?? runs.find((row) => row.id === id);
      return run ? json(run, 200) : json({ message: 'Not Found' }, 404);
    }
    return json(commits, commitsStatus);
  });
  return { fetch, urls };
}

/** An admin_config in memory, by document id, with the calls the watch and the sync make. */
function memoryStore(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([id, doc]) => [id, { ...doc, id, _etag: 'e1' }]));
  return {
    docs,
    readDoc: vi.fn(async (_c, id) => docs.get(id) ?? null),
    createDoc: vi.fn(async (_c, next) => {
      docs.set(next.id, { ...next, _etag: 'e1' });
    }),
    replaceDocIfMatch: vi.fn(async (_c, next) => {
      const current = docs.get(next.id);
      if (current && current._etag !== next._etag) {
        throw Object.assign(new Error('precondition'), { code: 412, statusCode: 412 });
      }
      docs.set(next.id, { ...next, _etag: `${next._etag}x` });
    }),
  };
}

const record = (over = {}) => ({
  id: SERVER_DEPLOY_WATCH_DOC_ID,
  lastSuccessAt: iso(NOW.getTime() - HOUR),
  pendingCount: 2,
  pendingTruncated: false,
  oldestPendingAt: '2026-12-04T09:30:00.000Z',
  ...over,
});

describe('serverDeployAttention', () => {
  it('is one item while server code waits, due the day after the oldest merge, linking the deploy', () => {
    const [item, ...rest] = serverDeployAttention(record(), NOW.getTime());
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      key: 'server-deploy',
      title: SERVER_DEPLOY_TITLE,
      since: '2026-12-04T09:30:00.000Z',
      due: '2026-12-05',
      leadDays: 0,
      href: DEPLOY_WORKFLOW_URL,
      count: 2,
      high: false,
    });
    expect(item.detail).toContain('2 merges to main changed server code (functions/)');
    expect(item.detail).toContain('2026-12-04 09:30 UTC');
  });

  it('says "or more" when the read was cut, and turns high after a day', () => {
    const [item] = serverDeployAttention(
      record({ pendingCount: 30, pendingTruncated: true, oldestPendingAt: '2026-12-02T09:00:00.000Z' }),
      NOW.getTime()
    );
    expect(item.detail).toContain('30 or more merges');
    expect(item.detail).toContain('waiting since the deploy at 2026-12-02 09:00 UTC');
    expect(item.high).toBe(true);
    const [one] = serverDeployAttention(record({ pendingCount: 1 }), NOW.getTime());
    expect(one.detail).toContain('1 merge to main');
  });

  it.each([
    ['no record', null],
    ['nothing waiting', record({ pendingCount: 0, oldestPendingAt: null })],
    ['GitHub never read', record({ lastSuccessAt: null })],
    ['the last good read is stale', record({ lastSuccessAt: iso(NOW.getTime() - STALE_AFTER_MS - 1) })],
    ['no time for the oldest merge', record({ oldestPendingAt: 'yesterday' })],
    ['a count that is not a count', record({ pendingCount: '2' })],
  ])('is nothing with %s', (_why, value) => {
    expect(serverDeployAttention(value, NOW.getTime())).toEqual([]);
  });
});

describe('reading GitHub', () => {
  it('asks for few enough runs that the answer stays well under the fetch cap', () => {
    expect(RUNS_PER_READ).toBe(10);
  });

  it('takes a run as a deploy only when its own record says completed and success', () => {
    expect(deployOf(deployRun())).toEqual({ runId: 5001, sha: DEPLOYED, atMs: Date.parse(DEPLOYED_AT) });
    expect(deployOf(deployRun({ conclusion: 'failure' }))).toBeNull();
    expect(deployOf(deployRun({ status: 'in_progress', conclusion: null }))).toBeNull();
    expect(deployOf(deployRun({ status: 'queued', conclusion: 'success' }))).toBeNull();
    expect(deployOf(null)).toBeNull();
  });

  it('refuses a successful run without its commit, rather than guess', () => {
    expect(() => deployOf(deployRun({ head_sha: '../x' }))).toThrow(expect.objectContaining({ code: 'UPSTREAM_SHAPE' }));
    expect(() => deployOf(deployRun({ head_commit: null }))).toThrow(expect.objectContaining({ code: 'UPSTREAM_SHAPE' }));
  });

  it('reads every listed run by id except one the list already shows finished without success', () => {
    const rows = [
      deployRun({ id: 9, status: 'in_progress', conclusion: null }),
      deployRun({ id: 8, status: 'completed', conclusion: 'failure' }),
      deployRun({ id: 7, status: 'queued', conclusion: null }),
      deployRun({ id: 6, status: 'completed', conclusion: 'cancelled' }),
      deployRun({ id: 5 }),
      { id: 'x' },
    ];
    expect(candidateRunIds(rows)).toEqual([9, 7, 5]);
    expect(() => candidateRunIds(null)).toThrow(expect.objectContaining({ code: 'UPSTREAM_SHAPE' }));
  });

  it('counts the server commits after the deployed one, leaving the deployed one out', () => {
    const deploy = deployOf(deployRun());
    const rows = [commit(3, '2026-12-04T11:00:00Z'), commit(2, '2026-12-04T09:30:00Z'), commit(1, DEPLOYED_AT)];
    expect(pendingCommits(rows, deploy)).toEqual({
      count: 2,
      truncated: false,
      oldestMs: Date.parse('2026-12-04T09:30:00Z'),
      newestMs: Date.parse('2026-12-04T11:00:00Z'),
    });
    expect(pendingCommits([commit(1, DEPLOYED_AT)], deploy).count).toBe(0);
    const full = Array.from({ length: COMMITS_PER_READ }, (_, i) => commit(100 + i, '2026-12-04T11:00:00Z'));
    expect(pendingCommits(full, deploy).truncated).toBe(true);
    // A full page may not reach the oldest waiting merge: the deploy's own
    // time stands in for it, so the reminder is never late.
    expect(pendingCommits(full, deploy).oldestMs).toBe(deploy.atMs);
  });
});

describe('createServerDeployWatch', () => {
  const watch = (store, gh, extra = {}) =>
    createServerDeployWatch({ store, fetch: gh.fetch, now: () => NOW, log: {}, syncReminders: vi.fn(async () => ({ synced: true })), ...extra });

  it('stores what is waiting, asks GitHub for main only, and syncs the reminder row', async () => {
    const store = memoryStore();
    const gh = github({ commits: [commit(2, '2026-12-04T09:30:00Z'), commit(1, DEPLOYED_AT)] });
    const syncReminders = vi.fn(async () => ({ synced: true }));
    const outcome = await watch(store, gh, { syncReminders }).checkIfDue();
    expect(outcome).toMatchObject({ checked: true, ok: true, pending: 1, written: true, synced: true });
    expect(gh.urls[0]).toBe(
      'https://api.github.com/repos/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml/runs?branch=main&per_page=10'
    );
    expect(gh.urls[1]).toBe('https://api.github.com/repos/saulpatinojr/HCW-HybridCloudWorks/actions/runs/5001');
    expect(gh.urls[2]).toContain('/commits?sha=main&path=functions&since=2026-12-03T10%3A00%3A00.000Z');
    expect(gh.urls).toHaveLength(3);
    expect(store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID)).toMatchObject({
      deployedSha: DEPLOYED,
      deployRunId: 5001,
      pendingCount: 1,
      oldestPendingAt: '2026-12-04T09:30:00.000Z',
      lastSuccessAt: NOW.toISOString(),
      lastError: null,
    });
    expect(syncReminders).toHaveBeenCalledTimes(1);
  });

  it('reads at most once in WATCH_INTERVAL_MS', async () => {
    const store = memoryStore({ [SERVER_DEPLOY_WATCH_DOC_ID]: { lastAttemptAt: iso(NOW.getTime() - WATCH_INTERVAL_MS + 1000) } });
    const gh = github();
    expect(await watch(store, gh).checkIfDue()).toEqual({ checked: false, reason: 'not due' });
    expect(gh.fetch).not.toHaveBeenCalled();
  });

  it('records a failed read quietly, keeps the last good time, and syncs nothing', async () => {
    const before = record({ lastSuccessAt: iso(NOW.getTime() - 2 * HOUR), lastAttemptAt: iso(NOW.getTime() - 2 * HOUR) });
    const store = memoryStore({ [SERVER_DEPLOY_WATCH_DOC_ID]: before });
    const warn = vi.fn();
    const syncReminders = vi.fn();
    const outcome = await watch(store, github({ runsStatus: 503 }), { syncReminders, log: { warn } }).checkIfDue();
    expect(outcome).toMatchObject({ checked: true, ok: false, pending: null, written: true, synced: false });
    const stored = store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID);
    expect(stored.lastSuccessAt).toBe(before.lastSuccessAt);
    expect(stored.lastError).toMatch(/^[A-Z_]+: /);
    expect(syncReminders).not.toHaveBeenCalled();
    // The log line names a code, never a URL or a commit.
    expect(warn.mock.calls[0][0]).toMatch(/^\[server-deploy-watch\] the deploy state could not be read \([A-Z_a-z]+\)/);
    expect(warn.mock.calls[0][0]).not.toMatch(/github|http/i);
  });

  it('takes a newer run the list still shows as running when its own record says it succeeded', async () => {
    const NEWER = sha(2);
    const NEWER_AT = '2026-12-04T12:00:00Z';
    const finished = deployRun({ id: 5002, head_sha: NEWER, head_commit: { id: NEWER, timestamp: NEWER_AT } });
    const store = memoryStore();
    const gh = github({
      runs: [{ ...finished, status: 'in_progress', conclusion: null }, deployRun()],
      byId: { 5002: finished },
      commits: [commit(2, NEWER_AT)],
    });
    const outcome = await watch(store, gh).checkIfDue();
    expect(outcome).toMatchObject({ ok: true, pending: 0 });
    expect(store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID)).toMatchObject({ deployedSha: NEWER, deployRunId: 5002 });
    // It stopped at the first success: the older run was never read.
    expect(gh.urls.filter((url) => /\/actions\/runs\//.test(url))).toEqual([
      'https://api.github.com/repos/saulpatinojr/HCW-HybridCloudWorks/actions/runs/5002',
    ]);
  });

  it('reads past a run that is still running and skips listed failures without reading them', async () => {
    const store = memoryStore();
    const gh = github({
      runs: [
        deployRun({ id: 5004, status: 'in_progress', conclusion: null }),
        deployRun({ id: 5003, conclusion: 'failure' }),
        deployRun(),
      ],
      commits: [commit(1, DEPLOYED_AT)],
    });
    const outcome = await watch(store, gh).checkIfDue();
    expect(outcome).toMatchObject({ ok: true, pending: 0 });
    expect(store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID).deployRunId).toBe(5001);
    expect(gh.urls.filter((url) => /\/actions\/runs\//.test(url)).map((url) => url.split('/').pop())).toEqual(['5004', '5001']);
  });

  it('says nothing when no deploy in the list succeeded', async () => {
    const store = memoryStore();
    const gh = github({ runs: [deployRun({ conclusion: 'failure' }), deployRun({ id: 5000, status: 'queued', conclusion: null })] });
    const outcome = await watch(store, gh).checkIfDue();
    expect(outcome.ok).toBe(false);
    // One read by id (the queued run), no paging past the list, and no commits read.
    expect(gh.urls).toHaveLength(2);
    expect(store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID).lastError).toMatch(/^NO_DEPLOY_FOUND: /);
    expect(serverDeployAttention(store.docs.get(SERVER_DEPLOY_WATCH_DOC_ID), NOW.getTime())).toEqual([]);
  });

  it('leaves the record to another instance that wrote first', async () => {
    const store = memoryStore({ [SERVER_DEPLOY_WATCH_DOC_ID]: { lastAttemptAt: iso(NOW.getTime() - 2 * HOUR) } });
    store.replaceDocIfMatch.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 412, statusCode: 412 }));
    const syncReminders = vi.fn();
    const outcome = await watch(store, github(), { syncReminders }).checkIfDue();
    expect(outcome).toMatchObject({ written: false, synced: false });
    expect(syncReminders).not.toHaveBeenCalled();
  });

  it('runs from checkAgentHealth, and a watch that throws never fails that run', async () => {
    const store = { queryDocs: vi.fn(async () => []) };
    const ok = await createAgentHealthCheck({
      store,
      now: () => NOW,
      deployWatch: { checkIfDue: vi.fn(async () => ({ checked: true, ok: true, pending: 2 })) },
    }).run();
    expect(ok.deployWatch).toBe('pending');
    const warn = vi.fn();
    const failed = await createAgentHealthCheck({
      store,
      now: () => NOW,
      log: { warn },
      deployWatch: { checkIfDue: vi.fn(async () => Promise.reject(new Error('boom'))) },
    }).run();
    expect(failed.deployWatch).toBe('failed');
    expect(warn).toHaveBeenCalledWith('[checkAgentHealth] the server deploy watch failed (error)');
  });
});

describe('the reminder row', () => {
  it('is one valid row from the item, with a fixed id and title so its stamps are kept', () => {
    const rows = wantedServerDeployRows(serverDeployAttention(record(), NOW.getTime()));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: SERVER_DEPLOY_ROW_ID,
      title: SERVER_DEPLOY_TITLE,
      dueDate: '2026-12-05',
      leadDays: 0,
      url: DEPLOY_WORKFLOW_URL,
      done: false,
    });
    expect(() => normalizeReminders({ reminders: rows })).not.toThrow();
    expect(wantedServerDeployRows([])).toEqual([]);
  });

  it('is added while a deploy waits, keeps the timer’s stamps, and goes once it is deployed', async () => {
    const store = memoryStore({
      [SERVER_DEPLOY_WATCH_DOC_ID]: record(),
      [REMINDERS_CONFIG_ID]: { reminders: [{ id: 'my-own', title: 'Mine', dueDate: '2026-12-10', leadDays: 1 }] },
    });
    const now = () => NOW;
    expect(await syncServerDeployReminders({ store, now })).toMatchObject({ synced: true, changed: true, reminders: 1 });
    let rows = store.docs.get(REMINDERS_CONFIG_ID).reminders;
    expect(rows.map((row) => row.id)).toEqual(['my-own', SERVER_DEPLOY_ROW_ID]);

    // The daily timer said it; another merge lands on top; the stamp stays.
    const sheet = store.docs.get(REMINDERS_CONFIG_ID);
    store.docs.set(REMINDERS_CONFIG_ID, {
      ...sheet,
      reminders: sheet.reminders.map((row) =>
        row.id === SERVER_DEPLOY_ROW_ID ? { ...row, notified: { due: '2026-12-05T13:00:00.000Z' } } : row
      ),
    });
    store.docs.set(SERVER_DEPLOY_WATCH_DOC_ID, record({ pendingCount: 3 }));
    await syncServerDeployReminders({ store, now });
    rows = store.docs.get(REMINDERS_CONFIG_ID).reminders;
    expect(rows.find((row) => row.id === SERVER_DEPLOY_ROW_ID).notified).toEqual({ due: '2026-12-05T13:00:00.000Z' });

    // Deployed: the row goes, the owner's own row stays.
    store.docs.set(SERVER_DEPLOY_WATCH_DOC_ID, record({ pendingCount: 0, oldestPendingAt: null }));
    await syncServerDeployReminders({ store, now });
    expect(store.docs.get(REMINDERS_CONFIG_ID).reminders.map((row) => row.id)).toEqual(['my-own']);
  });

  it('leaves the row and its stamps alone for the first day GitHub cannot be read, then takes it away', async () => {
    const said = wantedServerDeployRows(serverDeployAttention(record(), NOW.getTime())).map((row) => ({
      ...row,
      notified: { due: '2026-12-04T13:00:00.000Z' },
    }));
    const unreadFor = (ms) =>
      memoryStore({
        [SERVER_DEPLOY_WATCH_DOC_ID]: record({ lastSuccessAt: iso(NOW.getTime() - ms) }),
        [REMINDERS_CONFIG_ID]: { reminders: said },
      });

    const hours = unreadFor(STALE_AFTER_MS + HOUR);
    expect(unreadButRecent(hours.docs.get(SERVER_DEPLOY_WATCH_DOC_ID), NOW.getTime())).toBe(true);
    expect(await syncServerDeployReminders({ store: hours, now: () => NOW })).toEqual({ synced: false, reason: 'unread' });
    expect(hours.docs.get(REMINDERS_CONFIG_ID).reminders[0].notified).toEqual({ due: '2026-12-04T13:00:00.000Z' });
    expect(hours.replaceDocIfMatch).not.toHaveBeenCalled();

    const days = unreadFor(KEEP_WHILE_UNREAD_MS + HOUR);
    expect(unreadButRecent(days.docs.get(SERVER_DEPLOY_WATCH_DOC_ID), NOW.getTime())).toBe(false);
    await syncServerDeployReminders({ store: days, now: () => NOW });
    expect(days.docs.get(REMINDERS_CONFIG_ID).reminders).toEqual([]);
  });

  it('counts only a stale read as unread: a fresh one, or none at all, is not', () => {
    expect(unreadButRecent(record(), NOW.getTime())).toBe(false);
    expect(unreadButRecent(null, NOW.getTime())).toBe(false);
    expect(unreadButRecent(record({ lastSuccessAt: null }), NOW.getTime())).toBe(false);
  });

  it('is a provider of the reminders sheet, kept from the Dashboard’s reminders source and shown to a key only with the Platform switch', () => {
    expect(REMINDER_PROVIDERS.map((provider) => provider.id)).toContain('server-deploy');
    const provider = PROVIDED_ROWS.find((row) => SERVER_DEPLOY_ROW_ID.startsWith(row.prefix));
    expect(provider).toMatchObject({ reserved: 1, agentSection: 'admin.platform', ownDashboardSource: true });
  });
});

describe('the Dashboard source', () => {
  const source = OTHER_SOURCES.find((row) => row.id === 'server-deploy');
  const storeWith = (doc) => ({ readDoc: vi.fn(async (_c, id) => (id === SERVER_DEPLOY_WATCH_DOC_ID ? doc : null)) });

  it('is a governance source an editor may list', () => {
    expect(source).toMatchObject({ category: 'governance', role: 'editor' });
  });

  it('shows the waiting deploy, linking the workflow', async () => {
    const { items, truncated } = await source.collect({ store: storeWith(record()), now: () => NOW });
    expect(truncated).toBe(false);
    expect(items).toEqual([
      expect.objectContaining({
        id: 'server_deploy:server-deploy',
        category: 'governance',
        kind: 'server_deploy',
        title: SERVER_DEPLOY_TITLE,
        stage: 'deploy',
        priority: 'normal',
        waitingSince: '2026-12-04T09:30:00.000Z',
        href: DEPLOY_WORKFLOW_URL,
        source: { collection: 'admin_config', id: SERVER_DEPLOY_WATCH_DOC_ID },
      }),
    ]);
  });

  it('shows nothing when nothing waits, or nothing is known', async () => {
    expect((await source.collect({ store: storeWith(null), now: () => NOW })).items).toEqual([]);
    expect(
      (await source.collect({ store: storeWith(record({ pendingCount: 0 })), now: () => NOW })).items
    ).toEqual([]);
  });
});
