/** The first ledger rows, added once by the watch; and the low Claude credit it tells about. */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';

import { AI_SERVICES, firstEntryId } from './ai-services.js';
import { collectRenewals } from './collector.js';
import { ensureFirstEntries, withFirstEntries } from './first-entries.js';
import { LEDGER_DOC_ID, changeLedger, readLedger } from './ledger-store.js';
import { MAX_ITEMS, normalizeFields } from './services.js';
import { computeSignals } from './signals.js';
import { SNAPSHOT_DOC_ID, buildSummary } from './snapshot.js';
import { createCostWatch } from './watch.js';

const NOW = new Date('2026-11-10T12:00:00.000Z');
const now = () => NOW;
const IDS = ['elevenlabs', 'perplexity', 'claude-subscription', 'github-copilot', 'plaud', 'firecrawl'];
const LEDGER = `admin_config/${LEDGER_DOC_ID}`;
const SNAPSHOT = `admin_config/${SNAPSHOT_DOC_ID}`;
const names = (state) => state.items.map((item) => item.name);
const run = async (store) => ensureFirstEntries({ store, ledger: await readLedger(store), now });

describe('ensureFirstEntries', () => {
  it('adds one row per subscription with no price, plan or date, then writes nothing more', async () => {
    const store = memoryStore();
    const first = await run(store);
    expect(first.added).toBe(6);
    const doc = store.get('admin_config', LEDGER_DOC_ID);
    expect(doc.items.map((item) => item.id)).toEqual(IDS.map(firstEntryId));
    expect(doc.items.every((item) => item.amount === null && item.plan === '' && item.nextRenewal === null && item.category === 'ai')).toBe(true);
    expect(doc.firstEntries).toEqual(IDS);
    expect(await run(store)).toMatchObject({ added: 0 });
    expect(store.replaceDocIfMatch).not.toHaveBeenCalled();
  });

  it('does not bring back a row the owner deleted, and survives other saves', async () => {
    const store = memoryStore();
    await run(store);
    await changeLedger(store, (state) => ({ write: true, state: { ...state, items: [] } }));
    expect((await run(store)).added).toBe(0);
    expect(store.get('admin_config', LEDGER_DOC_ID).items).toEqual([]);
  });

  it('leaves alone what the owner already listed, or may have listed, in any capitals', () => {
    const own = [
      { id: 'a', vendor: 'PLAUD EMBEDDED', name: 'Recorder' },
      { id: 'b', vendor: '', name: 'perplexity pro' },
      { id: 'c', vendor: 'Anthropic', name: 'Invoice' },
      { id: 'd', vendor: '', name: 'Copilot' },
      { id: 'e', vendor: 'elevenlabs', name: 'Voice', status: 'cancelled' },
    ];
    const { state, added } = withFirstEntries({ items: own, settings: {} }, NOW.toISOString());
    expect(added).toBe(1);
    expect(names(state)).toEqual(['Recorder', 'perplexity pro', 'Invoice', 'Copilot', 'Voice', 'Firecrawl']);
    expect(state.firstEntries).toEqual(IDS);
  });

  it('stops at the row limit and adds the rest once there is room', () => {
    const items = Array.from({ length: MAX_ITEMS - 1 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));
    const full = withFirstEntries({ items, settings: {} }, NOW.toISOString());
    expect(full.state.items).toHaveLength(MAX_ITEMS);
    expect(full.state.firstEntries).toEqual(['elevenlabs']);
    expect(withFirstEntries(full.state, NOW.toISOString()).changed).toBe(false);
    const roomy = withFirstEntries({ ...full.state, items: full.state.items.slice(20) }, NOW.toISOString());
    expect(roomy.added).toBe(5);
  });

  it('applies again to what another writer saved in between', async () => {
    const store = memoryStore({ [LEDGER]: { id: LEDGER_DOC_ID, items: [] } });
    const original = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementationOnce(async () => {
      const stored = await store.readDoc('admin_config', LEDGER_DOC_ID);
      await original('admin_config', { ...stored, items: [{ id: 'mine', name: 'Perplexity' }] }, { partitionKey: 'admin_config' });
      throw Object.assign(new Error('p'), { code: 412 });
    });
    expect((await run(store)).added).toBe(5);
    expect(names(await readLedger(store)).filter((name) => name === 'Perplexity')).toHaveLength(1);
  });

  it('raises no alert, no calendar item and no money', async () => {
    const store = memoryStore();
    const { ledger } = await run(store);
    const summary = buildSummary({ snapshot: null, ledger, now: NOW });
    expect(summary.signals.map((signal) => signal.id)).toEqual(['data:never-read']);
    expect(summary.services).toMatchObject({ count: 6, monthlyEquivalent: 0, upcoming: [], overdue: [] });
    expect(summary.ai.summary).toMatchObject({ monthlySubscriptionsKnownUsd: 0, subscriptionEntriesWithoutPrice: 6 });
    expect(await collectRenewals({ store, from: new Date('2026-01-01'), to: new Date('2027-12-31'), now })).toEqual([]);
  });

  it('offers only entries the form would accept', () => {
    for (const { firstEntry } of AI_SERVICES.filter((service) => service.firstEntry)) {
      expect(() => normalizeFields({ ...firstEntry })).not.toThrow();
    }
  });
});

describe('the Claude credit warning', () => {
  const balance = { amountUsd: 40, date: '2026-11-01', countedFrom: '2026-11-01T00:00:00.000Z', typedAt: '2026-11-02T08:00:00.000Z' };
  const signalsAt = (spentUsd, typed = balance) => {
    const snapshot = { readAt: NOW.toISOString(), claudeCredit: { countedFrom: balance.countedFrom, spentUsd, calls: 3, unpricedCalls: 1, readAt: NOW.toISOString() } };
    const settings = { claudeBalance: typed };
    return computeSignals(buildSummary({ snapshot, ledger: { items: [], settings }, now: NOW }), settings, NOW);
  };

  it('warns at 20 % left, is critical at 5 %, and is quiet above or with no balance', () => {
    expect(signalsAt(31.9)).toEqual([]);
    const [warning] = signalsAt(32);
    expect(warning).toMatchObject({ id: 'anthropic:credit:20:20261102080000000', severity: 'warning', href: '/admin/cost?tab=ai' });
    expect(warning.detail).toContain('About USD 8.00 left of the USD 40.00 you recorded for 2026-11-01. 1 call had no known price');
    expect(warning.detail).toContain('https://platform.claude.com/spending/billing');
    expect(signalsAt(38)[0]).toMatchObject({ id: 'anthropic:credit:5:20261102080000000', severity: 'critical' });
    expect(signalsAt(90)).toHaveLength(1);
    expect(signalsAt(38, null)).toEqual([]);
  });

  it('is told once per level, and again for a newly typed balance', async () => {
    let spent = 33;
    const store = memoryStore(
      {
        [LEDGER]: { id: LEDGER_DOC_ID, items: [], claudeBalance: balance, firstEntries: IDS },
        [SNAPSHOT]: { id: SNAPSHOT_DOC_ID, readAt: NOW.toISOString(), azure: { available: true, scopes: [] } },
      },
      { query: () => [{ estimatedCostUsd: spent }] }
    );
    const notifier = { notifyTelegram: vi.fn(async () => ({ sent: true })) };
    let hour = 0;
    const check = async () => {
      hour += 1;
      const at = new Date(NOW.getTime() + hour * 3_600_000);
      return createCostWatch({ store, notifier, now: () => at, env: {} }).checkIfDue();
    };
    const type = (over) => changeLedger(store, (state) => ({ write: true, state: { ...state, settings: { ...state.settings, claudeBalance: { ...balance, ...over } } } }));
    // The first check finds a balance nobody has read the spend for, and reads it.
    expect(await check()).toMatchObject({ refreshed: false, told: 1 });
    expect(await check()).toMatchObject({ told: 0 });
    // A new amount for the same day: the same spend, and the owner is told again.
    await type({ amountUsd: 41, typedAt: '2026-11-10T13:30:00.000Z' });
    expect(await check()).toMatchObject({ told: 1 });
    spent = 40;
    await type({ amountUsd: 41, date: '2026-11-02', countedFrom: '2026-11-02T00:00:00.000Z', typedAt: '2026-11-10T14:30:00.000Z' });
    expect(await check()).toMatchObject({ told: 1 });
    expect(notifier.notifyTelegram.mock.calls.map(([message]) => message.severity)).toEqual(['warning', 'warning', 'critical']);
  });
});

describe('the watch', () => {
  it('goes on when the rows cannot be added or the spend cannot be read', async () => {
    const store = memoryStore({
      [LEDGER]: { id: LEDGER_DOC_ID, items: [], claudeBalance: { amountUsd: 40, date: '2026-11-01' } },
      [SNAPSHOT]: { id: SNAPSHOT_DOC_ID, readAt: NOW.toISOString(), azure: { available: true, scopes: [] } },
    });
    store.fail('admin_config', LEDGER_DOC_ID, 'replaceDocIfMatch', Object.assign(new Error('x'), { code: 503 }));
    store.queryDocs.mockRejectedValue(Object.assign(new Error('x'), { code: 503 }));
    const log = { warn: vi.fn(), info: vi.fn() };
    const watch = createCostWatch({ store, now, log, env: {} });
    expect(await watch.checkIfDue()).toMatchObject({ checked: true });
    expect(log.warn).toHaveBeenCalledTimes(2);
  });
});
