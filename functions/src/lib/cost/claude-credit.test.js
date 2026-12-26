/** The typed Claude balance: what is accepted, since when spend counts, the estimate, and the save route. */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { runCosmosQuery } from '../../../test/cosmos-predicate.js';

import { readAiCosts } from './ai.js';
import { balanceFromPage, keepLastReading, presentCredit, readClaudeSpend, storedBalance } from './claude-credit.js';
import { createCostHandlers } from './handlers.js';
import { DEFAULT_SETTINGS, LEDGER_DOC_ID, mergeSettings } from './ledger-store.js';
import { SNAPSHOT_DOC_ID, refreshSnapshot } from './snapshot.js';

const NOW = new Date('2026-11-10T12:00:00.000Z');
const fail = (message) => {
  throw new Error(message);
};
const fromPage = (value, current = null, at = NOW) => balanceFromPage(value, { at, current, fail });
const usage = (id, timestamp, estimatedCostUsd, over = {}) => ({ id, provider: 'anthropic', timestamp, estimatedCostUsd, ...over });

/** Five Claude calls over two months, one of another provider. */
const ROWS = [
  usage('old', '2026-10-19T23:59:59.000Z', 100),
  usage('oct', '2026-10-20T00:00:00.000Z', 1.25),
  usage('nov', '2026-11-02T08:00:00.000Z', 2),
  usage('nov-unpriced', '2026-11-03T08:00:00.000Z', 0, { unpriced: true }),
  usage('morning', '2026-11-10T09:00:00.000Z', 4),
  { ...usage('other', '2026-11-04T08:00:00.000Z', 50), provider: 'openai' },
];

/** The shared query runner reads whole documents only, so the field list is swapped for `*`. */
const runQuery = ({ query, ...rest }) => runCosmosQuery({ query: query.replace(/^SELECT .+? FROM/, 'SELECT * FROM'), ...rest });

function storeWith(initial = {}) {
  const docs = Object.fromEntries(ROWS.map((row) => [`ai_usage/${row.id}`, row]));
  return memoryStore({ ...docs, ...initial }, { query: runQuery });
}

describe('balanceFromPage', () => {
  it('counts from the save when the balance is from today, and from 00:00 UTC of an earlier day', () => {
    expect(fromPage({ amountUsd: 40, date: '2026-11-10' })).toEqual({
      amountUsd: 40, date: '2026-11-10', countedFrom: '2026-11-10T12:00:00.000Z', typedAt: '2026-11-10T12:00:00.000Z',
    });
    expect(fromPage({ amountUsd: '40.456', date: '2026-10-20' })).toMatchObject({ amountUsd: 40.46, countedFrom: '2026-10-20T00:00:00.000Z' });
  });

  it('keeps the count when the same amount and day are saved again, and starts again for a new one', () => {
    const current = fromPage({ amountUsd: 40, date: '2026-11-10' });
    const later = new Date('2026-11-10T18:00:00.000Z');
    expect(fromPage({ ...current }, current, later)).toBe(current);
    expect(fromPage({ amountUsd: 41, date: '2026-11-10' }, current, later).countedFrom).toBe(later.toISOString());
  });

  it('is empty for nothing, and refuses half a balance, a bad amount, a bad day or a later day', () => {
    for (const empty of [null, '', { amountUsd: '', date: '' }, { amountUsd: null, date: null }]) expect(fromPage(empty)).toBeNull();
    for (const bad of [5, [], { amountUsd: 5 }, { date: '2026-11-10' }, { amountUsd: -1, date: '2026-11-10' }, { amountUsd: true, date: '2026-11-10' }, { amountUsd: 'x', date: '2026-11-10' }, { amountUsd: 5, date: '2026-02-30' }, { amountUsd: 5, date: '2026-11-11' }, { amountUsd: 5, date: '2026-11-10', note: 'x' }]) {
      expect(() => fromPage(bad), JSON.stringify(bad)).toThrow(/claudeBalance/);
    }
  });

  it('reads a stored balance, and drops one edited into something unusable', () => {
    expect(storedBalance({ amountUsd: 5, date: '2026-11-01' })).toEqual({ amountUsd: 5, date: '2026-11-01', countedFrom: '2026-11-01T00:00:00.000Z', typedAt: '2026-11-01T00:00:00.000Z' });
    for (const bad of [undefined, null, [], { amountUsd: '5', date: '2026-11-01' }, { amountUsd: 5, date: 'x' }]) expect(storedBalance(bad)).toBeNull();
  });
});

describe('the estimate', () => {
  it('adds up Claude calls across a month boundary and counts the ones with no known price', async () => {
    const balance = fromPage({ amountUsd: 40, date: '2026-10-20' });
    const reading = await readClaudeSpend({ store: storeWith(), balance, at: NOW });
    expect(reading).toMatchObject({ spentUsd: 7.25, calls: 4, unpricedCalls: 1 });
    expect(presentCredit(balance, reading)).toMatchObject({
      state: 'estimated', balanceUsd: 40, estimatedSpentSinceUsd: 7.25, estimatedLeftUsd: 32.75, percentLeft: 81.9, callsSince: 4, unpricedCallsSince: 1,
    });
    // Typed today at noon: this morning's call is already in the balance.
    expect(await readClaudeSpend({ store: storeWith(), balance: fromPage({ amountUsd: 40, date: '2026-11-10' }), at: NOW })).toMatchObject({ calls: 0, spentUsd: 0 });
  });

  it('never goes below zero, and never uses a reading made for another balance', () => {
    const balance = fromPage({ amountUsd: 5, date: '2026-11-01' });
    const reading = { countedFrom: balance.countedFrom, spentUsd: 9, calls: 1, unpricedCalls: 0, readAt: 'x', failed: false };
    expect(presentCredit(balance, reading)).toMatchObject({ estimatedLeftUsd: 0, percentLeft: 0 });
    expect(presentCredit(balance, { ...reading, countedFrom: 'other' })).toMatchObject({ state: 'not-read-yet', estimatedLeftUsd: null });
    expect(presentCredit(null, reading)).toMatchObject({ state: 'not-typed', balanceUsd: null });
    expect(presentCredit({ ...balance, amountUsd: 0 }, { ...reading, spentUsd: 0 }).percentLeft).toBe(0);
  });

  it('is part of the AI read, says when it failed, and keeps the last good figures', async () => {
    const balance = fromPage({ amountUsd: 40, date: '2026-10-20' });
    const args = { env: {}, now: () => NOW, readCreditsImpl: async () => ({ configured: false, error: null }), claudeBalance: balance };
    const good = await readAiCosts({ store: storeWith(), ...args });
    expect(good.claudeCredit).toMatchObject({ spentUsd: 7.25 });
    expect(good.sources.at(-1)).toMatchObject({ id: 'claude-credit', ok: true });

    const failing = storeWith({ [`admin_config/${SNAPSHOT_DOC_ID}`]: { id: SNAPSHOT_DOC_ID, claudeCredit: good.claudeCredit } });
    failing.queryDocs.mockImplementation(async () => {
      throw Object.assign(new Error('down'), { code: 503 });
    });
    const doc = await refreshSnapshot({
      store: failing, now: () => NOW, env: {}, ledger: { items: [], settings: { ...DEFAULT_SETTINGS, claudeBalance: balance } },
      azureReader: { readAll: async () => ({ available: false, reason: 'x', scopes: [] }) },
    });
    expect(doc.sources.at(-1)).toMatchObject({ id: 'claude-credit', ok: false });
    expect(doc.claudeCredit).toEqual({ ...good.claudeCredit, failed: true });
    expect(keepLastReading({ countedFrom: 'a', failed: true }, { countedFrom: 'b', readAt: 'x' })).toMatchObject({ countedFrom: 'a' });
    expect(keepLastReading(null, good.claudeCredit)).toBeNull();
  });
});

describe('PUT cms/cost/settings', () => {
  const OLD_PAGE = { aiMonthlyBudgetUsd: 20, renewalLeadDays: 7, telegram: true, monthlyDigest: true, refreshHours: 6 };
  const setup = (initial) => {
    const store = storeWith(initial);
    const handlers = createCostHandlers({
      guard: { requireRole: async () => ({ user: { oid: 'o', name: 'O' }, role: 'editor', error: null }) },
      store, now: () => NOW, env: {},
    });
    const context = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
    const put = async (body) => {
      const response = await handlers.putSettings({ headers: { get: () => null }, json: async () => body }, context);
      return { status: response.status, ...JSON.parse(response.body) };
    };
    const card = async () => {
      const response = await handlers.summary({ query: { get: () => null }, headers: { get: () => null } }, context);
      return JSON.parse(response.body).ai.providers[0];
    };
    return { store, put, card, context };
  };
  const snapshot = { [`admin_config/${SNAPSHOT_DOC_ID}`]: { id: SNAPSHOT_DOC_ID, readAt: NOW.toISOString(), notified: { x: 'y' } } };

  it('saves the balance, reads its spend at once, and an old page’s save does not wipe it', async () => {
    const { store, put, card } = setup(snapshot);
    const saved = await put({ ...OLD_PAGE, claudeBalance: { amountUsd: 40, date: '2026-10-20' } });
    expect(saved.settings.claudeBalance).toMatchObject({ amountUsd: 40, date: '2026-10-20', countedFrom: '2026-10-20T00:00:00.000Z' });
    expect((await card()).credit).toMatchObject({ state: 'estimated', estimatedLeftUsd: 32.75 });
    expect(store.get('admin_config', SNAPSHOT_DOC_ID).notified).toEqual({ x: 'y' });

    const old = await put({ ...OLD_PAGE, refreshHours: 3 });
    expect(old.settings).toMatchObject({ refreshHours: 3, claudeBalance: { amountUsd: 40 } });
    expect((await put({ telegram: false })).settings).toMatchObject({ refreshHours: 3, telegram: false, aiMonthlyBudgetUsd: 20 });

    expect((await put({ claudeBalance: null })).settings.claudeBalance).toBeNull();
    expect((await card()).credit.state).toBe('not-typed');
    expect(store.audit.map((row) => row.details.claudeBalance)).toEqual(['set', 'kept', 'kept', 'cleared']);
    expect(JSON.stringify(store.audit)).not.toContain('amountUsd');
  });

  it('keeps the balance out of the stored `settings`, which an older server would refuse', async () => {
    const { store, put } = setup();
    await put({ claudeBalance: { amountUsd: 40, date: '2026-11-10' } });
    const doc = store.get('admin_config', LEDGER_DOC_ID);
    expect(Object.keys(doc.settings)).toEqual(Object.keys(OLD_PAGE));
    expect(doc.claudeBalance.amountUsd).toBe(40);
  });

  it('answers a bad balance with 400, and still saves when the spend cannot be read', async () => {
    const { store, put, card, context } = setup(snapshot);
    const bad = await put({ claudeBalance: { amountUsd: 40, date: '2026-11-11' } });
    expect(bad).toMatchObject({ status: 400, error: expect.stringContaining('cannot be after today') });
    store.queryDocs.mockRejectedValueOnce(Object.assign(new Error('secret'), { code: 503 }));
    expect((await put({ claudeBalance: { amountUsd: 40, date: '2026-10-20' } })).status).toBe(200);
    expect((await card()).credit.state).toBe('not-read-yet');
    expect(context.warn).toHaveBeenCalledWith(expect.stringContaining('(503)'));
  });

  it('merges purely, so a lost race may run it again', () => {
    const current = { ...DEFAULT_SETTINGS, refreshHours: 9 };
    expect(mergeSettings(current, { renewalLeadDays: 3 }, NOW)).toEqual({ ...current, renewalLeadDays: 3 });
    expect(mergeSettings(current, { refreshHours: null }, NOW).refreshHours).toBe(6);
    expect(() => mergeSettings(current, { nope: 1 }, NOW)).toThrow(/Unknown setting/);
  });
});
