/** Which row of the owner's ledger belongs to which AI card, and the section built from both. */
import { describe, expect, it } from 'vitest';

import { layOutAiSection, ledgerFacts } from './ai-section.js';
import { AI_SERVICES, assignLedgerRows, firstEntryId } from './ai-services.js';
import { DEFAULT_SETTINGS } from './ledger-store.js';
import { newItem, normalizeFields, presentItem, suggestionsFor } from './services.js';
import { buildSummary } from './snapshot.js';

const NOW = new Date('2026-11-10T12:00:00Z');
const stored = (id, fields) => newItem(normalizeFields({ name: id, ...fields }), { id, at: '2026-10-01T00:00:00.000Z' });
const row = (id, fields) => presentItem(stored(id, fields), '2026-11-10');
const cardOf = (fields, id = 'x') => {
  const found = [...assignLedgerRows([row(id, fields)])].filter(([, v]) => v.rows.length > 0).map(([card]) => card);
  return found.length === 1 ? found[0] : null;
};

describe('assignLedgerRows', () => {
  it.each([
    [{ vendor: 'elevenlabs', name: 'Creator' }, 'elevenlabs'],
    [{ vendor: '', name: 'Eleven Labs voice' }, 'elevenlabs'],
    [{ vendor: '', name: 'PERPLEXITY Pro' }, 'perplexity'],
    [{ vendor: 'Plaud Embedded', name: 'Recorder' }, 'plaud'],
    [{ vendor: 'GitHub', name: 'Copilot' }, 'github-copilot'],
    [{ vendor: 'Claude', name: 'Claude subscription' }, 'claude-subscription'],
    [{ vendor: 'Anthropic', name: 'Claude Max' }, 'claude-subscription'],
    [{ vendor: 'Anthropic', name: 'Max plan' }, 'claude-subscription'],
    [{ vendor: 'Anthropic', name: 'Anthropic' }, 'anthropic'],
    [{ vendor: 'Anthropic', name: 'Claude API credits' }, 'anthropic'],
    [{ vendor: 'OpenAI', name: 'ChatGPT' }, 'openai'],
    [{ vendor: 'Google', name: 'Gemini' }, 'gemini'],
  ])('puts %j on the %s card', (fields, card) => {
    expect(cardOf(fields)).toBe(card);
  });

  it.each([
    [{ vendor: 'GitHub', name: 'GitHub Pro' }],
    [{ vendor: 'Microsoft', name: 'Microsoft 365 Copilot' }],
    [{ vendor: 'Anthropic', name: 'Invoice' }],
    [{ vendor: '', name: 'Claude API and Max plan' }],
    [{ vendor: '', name: 'Perplexity and Plaud bundle' }],
    [{ vendor: '', name: 'Implaudible' }],
  ])('puts %j on no card', (fields) => {
    expect(cardOf(fields)).toBeNull();
  });

  it('finds a row the site added after it is renamed, unless its new words name another service', () => {
    const id = firstEntryId('perplexity');
    expect(cardOf({ vendor: 'P.', name: 'Research tool' }, id)).toBe('perplexity');
    expect(cardOf({ vendor: '', name: 'Firecrawl' }, id)).toBe('firecrawl');
  });
});

describe('ledgerFacts', () => {
  const factsOf = (items, card) => ledgerFacts(assignLedgerRows(items).get(card));

  it('gives the one row, says when the price is not filled in, and keeps "free" as an answer', () => {
    const paid = row('a', { vendor: 'Perplexity', plan: 'Pro', amount: 12, cycle: 'annual', nextRenewal: '2026-11-20' });
    expect(factsOf([paid], 'perplexity')).toMatchObject({
      state: 'matched', itemId: 'a', plan: 'Pro', priceKnown: true, amount: 12, currency: 'USD', cycle: 'annual',
      monthlyEquivalent: 1, nextRenewal: '2026-11-20', daysUntilRenewal: 10, status: 'active',
    });
    expect(factsOf([row('a', { vendor: 'Plaud' })], 'plaud')).toMatchObject({ state: 'matched', plan: null, priceKnown: false, amount: null, monthlyEquivalent: null });
    expect(factsOf([row('a', { vendor: 'Plaud', cycle: 'free' })], 'plaud')).toMatchObject({ priceKnown: true, monthlyEquivalent: 0 });
    expect(factsOf([], 'plaud')).toMatchObject({ state: 'none', itemId: null, priceKnown: false });
  });

  it('never picks between two rows, but lets a cancelled one give way', () => {
    const one = row('a', { vendor: 'Plaud', amount: 5 });
    const two = row('b', { vendor: 'Plaud Embedded', amount: 9 });
    expect(factsOf([one, two], 'plaud')).toMatchObject({ state: 'unclear', amount: null, possibleItemIds: ['a', 'b'] });
    expect(factsOf([one, { ...two, status: 'cancelled' }], 'plaud')).toMatchObject({ state: 'matched', itemId: 'a' });
    expect(factsOf([{ ...one, status: 'cancelled' }], 'plaud')).toMatchObject({ state: 'matched', status: 'cancelled' });
    const doubtful = row('c', { vendor: 'Anthropic', name: 'Invoice' });
    expect(factsOf([doubtful], 'claude-subscription')).toMatchObject({ state: 'unclear', possibleItemIds: ['c'] });
    expect(factsOf([row('d', { name: 'Copilot' })], 'github-copilot')).toMatchObject({ state: 'unclear', possibleItemIds: ['d'] });
  });
});

describe('the AI section of the summary', () => {
  const ORDER = AI_SERVICES.map((service) => service.id);
  const ledger = (items) => ({ items, settings: DEFAULT_SETTINGS });
  /** A snapshot as the version before this one stored it. */
  const oldSnapshot = {
    readAt: NOW.toISOString(),
    ai: {
      monthToDate: { costUsd: 3.5, calls: 4, unpricedCalls: 1, tokens: 9, byProvider: [], bySource: [] },
      providers: [
        { id: 'gemini', label: 'Google Gemini', kind: 'ledger', configured: true, monthToDate: 2, calls: 3 },
        { id: 'anthropic', label: 'Anthropic', kind: 'ledger', configured: true, monthToDate: 1.5, calls: 1, note: 'old' },
        { id: 'elevenlabs', label: 'ElevenLabs', kind: 'credits', configured: true, left: 9, limit: 10, percentLeft: 90, error: null, monthToDate: 0, calls: 0 },
      ],
    },
    sources: [{ id: 'ai-ledger', ok: true }],
  };

  it('shows every service in order from an old snapshot and from none', () => {
    const { ai } = buildSummary({ snapshot: oldSnapshot, ledger: ledger([]), now: NOW });
    expect(ai.providers.map((card) => card.id)).toEqual(ORDER);
    expect(ORDER.slice(0, 4)).toEqual(['anthropic', 'elevenlabs', 'foundry', 'perplexity']);
    expect(ORDER.at(-1)).toBe('gemini');
    expect(ai.providers[0]).toMatchObject({ label: 'Claude (Anthropic API)', kind: 'prepaid', monthToDate: 1.5, credit: { state: 'not-typed' } });

    const empty = buildSummary({ snapshot: null, ledger: ledger([]), now: NOW }).ai;
    expect(empty.providers.map((card) => card.id)).toEqual(ORDER);
    expect(empty.providers.every((card) => card.monthToDate === null)).toBe(true);
    expect(empty.summary).toEqual({
      estimatedUsageThisMonthUsd: null,
      unpricedCallsThisMonth: null,
      monthlySubscriptionsKnownUsd: 0,
      subscriptionEntries: 0,
      subscriptionEntriesWithoutPrice: 0,
      subscriptionEntriesInOtherCurrency: 0,
    });
  });

  it('shows ElevenLabs with its live credits and its ledger row', () => {
    const { ai } = buildSummary({ snapshot: oldSnapshot, ledger: ledger([stored('e', { vendor: 'ElevenLabs', plan: 'Example', amount: 7 })]), now: NOW });
    expect(ai.providers.find((card) => card.id === 'elevenlabs')).toMatchObject({ left: 9, percentLeft: 90, ledger: { plan: 'Example', amount: 7 } });
  });

  it('keeps usage and subscriptions apart, and counts each row once', () => {
    const items = [
      stored('a', { vendor: 'ElevenLabs', amount: 7 }),
      stored('b', { vendor: 'Plaud', amount: 24, cycle: 'annual', category: 'content' }),
      stored('c', { vendor: 'Plaud Embedded', amount: 3, category: 'ai' }),
      stored('d', { vendor: 'Perplexity', category: 'ai' }),
      stored('e', { name: 'Some other AI tool', amount: 1, category: 'ai' }),
      stored('f', { vendor: 'Firecrawl', amount: 50, currency: 'EUR' }),
      stored('g', { vendor: 'OpenAI', amount: 99, status: 'cancelled', category: 'ai' }),
      stored('h', { name: 'Domain', amount: 40, category: 'infrastructure' }),
    ];
    const { ai, services } = buildSummary({ snapshot: oldSnapshot, ledger: ledger(items), now: NOW });
    expect(ai.summary).toEqual({
      estimatedUsageThisMonthUsd: 3.5,
      unpricedCallsThisMonth: 1,
      monthlySubscriptionsKnownUsd: 13,
      subscriptionEntries: 6,
      subscriptionEntriesWithoutPrice: 1,
      subscriptionEntriesInOtherCurrency: 1,
    });
    expect(ai.monthToDate.costUsd).toBe(3.5);
    expect(services.count).toBe(8);
  });

  it('says the usage is unknown when its ledger could not be read', () => {
    const snapshot = { ...oldSnapshot, sources: [{ id: 'ai-ledger', ok: false }] };
    expect(buildSummary({ snapshot, ledger: ledger([]), now: NOW }).ai.summary.estimatedUsageThisMonthUsd).toBeNull();
    expect(layOutAiSection({ ai: {}, items: [], balance: null, reading: null, usageRead: false }).providers).toHaveLength(ORDER.length);
  });
});

describe('suggestionsFor', () => {
  it('does not suggest a service the ledger already has under another name', () => {
    const names = (items) => suggestionsFor(items).map((s) => s.name);
    expect(names([])).toEqual(expect.arrayContaining(['Plaud Embedded', 'Perplexity', 'Claude subscription']));
    expect(names([{ vendor: 'Plaud', name: 'Plaud' }])).not.toContain('Plaud Embedded');
    expect(names([{ vendor: '', name: 'Perplexity Pro' }])).not.toContain('Perplexity');
  });
});
