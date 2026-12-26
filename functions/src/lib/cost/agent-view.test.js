import { describe, expect, it } from 'vitest';
import { decisionsFor, isHiddenCreditAlert, settingsFor, summaryFor } from './agent-view.js';
import { AI_SERVICES } from './ai-services.js';
import { computeSignals } from './signals.js';
import { COST_SOURCE } from './watch.js';

const PERSON = { oid: 'o' };
const AGENT = { oid: 'agent', agent: 'koda', isAgent: true };

const credit = {
  state: 'estimated', percentLeft: 4, estimatedLeftUsd: 8, balanceUsd: 200, balanceDate: '2026-12-01',
  typedAt: '2026-12-01T00:00:00Z', unpricedCallsSince: 0, billingUrl: 'https://example.com',
};
const claude = AI_SERVICES.find((service) => service.kind === 'prepaid');
const summary = () => {
  const ai = { providers: [{ id: claude.id, label: 'Claude', kind: 'prepaid', monthToDate: 3, credit }, { id: 'elevenlabs', kind: 'credits', configured: true, percentLeft: 10, left: 1, limit: 10, label: 'ElevenLabs' }] };
  const partial = { readAt: '2026-12-26T00:00:00Z', period: {}, azure: null, ai, services: { items: [] } };
  return {
    ...partial,
    signals: computeSignals(partial, { leadDays: 7 }, new Date('2026-12-26T01:00:00Z')),
    sources: [{ id: 'claude-credit', ok: true }, { id: 'ai-ledger', ok: true }],
    settings: { claudeBalance: { amountUsd: 200 }, telegram: true },
  };
};

describe('the prepaid Claude credit and an agent key', () => {
  it('shows a person everything', () => {
    const whole = summary();
    expect(summaryFor(PERSON, whole)).toBe(whole);
    expect(settingsFor(PERSON, whole.settings)).toBe(whole.settings);
    expect(whole.signals.some((signal) => signal.title.startsWith('Claude credit'))).toBe(true);
    expect(isHiddenCreditAlert(PERSON, { source: COST_SOURCE, title: 'Claude credit is at about 4 %' })).toBe(false);
  });

  it('leaves the credit out of every part of the summary for an agent key, and nothing else', () => {
    const seen = summaryFor(AGENT, summary());
    const text = JSON.stringify(seen);
    expect(text).not.toMatch(/claude credit|claudeBalance|claude-credit|balanceUsd|estimatedLeft|200/i);
    expect(seen.ai.providers[0]).toMatchObject({ id: claude.id, monthToDate: 3 });
    expect(seen.signals.some((signal) => signal.id.startsWith('elevenlabs:credits'))).toBe(true);
    expect(seen.settings).toEqual({ telegram: true });
  });

  it('leaves it out of the Dashboard and the alert log', () => {
    const items = summary().signals.map((signal) => ({ id: `cost:${signal.id}`, title: signal.title }));
    const sources = [{ id: 'cost', count: items.length }, { id: 'jobs', count: 4 }];
    expect(decisionsFor(PERSON, { items, sources })).toEqual({ items, sources });
    const { items: seen, sources: rows } = decisionsFor(AGENT, { items, sources });
    expect(rows).toEqual([{ id: 'cost', count: items.length - 1 }, { id: 'jobs', count: 4 }]);
    expect(seen.length).toBe(items.length - 1);
    expect(JSON.stringify(seen)).not.toContain('Claude credit');
    const alert = { source: COST_SOURCE, title: summary().signals.find((signal) => signal.id.includes(':credit:')).title };
    expect(isHiddenCreditAlert(AGENT, alert)).toBe(true);
    expect(isHiddenCreditAlert(AGENT, { ...alert, title: `Sent again: ${alert.title}` })).toBe(true);
    expect(isHiddenCreditAlert(AGENT, { source: COST_SOURCE, title: 'Azure spend' })).toBe(false);
  });

});
