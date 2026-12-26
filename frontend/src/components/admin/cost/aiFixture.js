/**
 * The AI section as the server lays it out since the AI cost change: twelve
 * services in one fixed order, each with what the owner typed about it
 * (`ledger`), plus a small `summary`. Field for field as
 * functions/src/lib/cost/ai-section.js answers it; every number is invented.
 *
 * `fixture.js` keeps the shape an older server sends, so both are tested.
 */
import { SUMMARY } from './fixture';

export const NO_ROW = Object.freeze({
  state: 'none',
  itemId: null,
  name: null,
  plan: null,
  priceKnown: false,
  amount: null,
  currency: null,
  cycle: null,
  monthlyEquivalent: null,
  nextRenewal: null,
  daysUntilRenewal: null,
  autoRenew: null,
  status: null,
  link: null,
  possibleItemIds: [],
});

/** A matched row; the defaults are one the owner has not filled in yet. */
export const row = (itemId, over = {}) => ({
  ...NO_ROW,
  state: 'matched',
  itemId,
  currency: 'USD',
  cycle: 'monthly',
  autoRenew: true,
  status: 'active',
  ...over,
});

export const NO_CREDIT = Object.freeze({
  state: 'not-typed',
  balanceUsd: null,
  balanceDate: null,
  countedFrom: null,
  typedAt: null,
  estimatedSpentSinceUsd: null,
  estimatedLeftUsd: null,
  percentLeft: null,
  callsSince: null,
  unpricedCallsSince: null,
  readAt: null,
  lastReadFailed: false,
  billingUrl: 'https://platform.claude.com/spending/billing',
});

export const ESTIMATED_CREDIT = Object.freeze({
  ...NO_CREDIT,
  state: 'estimated',
  balanceUsd: 40,
  balanceDate: '2026-11-03',
  countedFrom: '2026-11-03T00:00:00.000Z',
  typedAt: '2026-11-04T09:00:00.000Z',
  estimatedSpentSinceUsd: 10,
  estimatedLeftUsd: 30,
  percentLeft: 75,
  callsSince: 61,
  unpricedCallsSince: 2,
  readAt: '2026-11-13T14:02:11.000Z',
});

/** The twelve services, `[id, label, kind]`, in the server's order (held to it by aiCards.test.jsx). */
export const AI_CARDS = Object.freeze([
  ['anthropic', 'Claude (Anthropic API)', 'prepaid'],
  ['elevenlabs', 'ElevenLabs', 'credits'],
  ['foundry', 'Microsoft Foundry (Azure)', 'azure-budget'],
  ['perplexity', 'Perplexity', 'subscription'],
  ['claude-subscription', 'Claude subscription', 'subscription'],
  ['github-copilot', 'GitHub Copilot', 'subscription'],
  ['plaud', 'Plaud', 'subscription'],
  ['replicate', 'Replicate (images)', 'budget'],
  ['firecrawl', 'Firecrawl', 'subscription'],
  ['openai', 'OpenAI', 'ledger'],
  ['nvidia', 'NVIDIA API', 'free'],
  ['gemini', 'Google Gemini', 'ledger'],
]);

/** The services that need no key of the site's own, so they are never "not read yet". */
const NEEDS_NO_KEY = new Set(['foundry', 'perplexity', 'claude-subscription', 'github-copilot']);

/** Every service before anything has been read and with nothing typed. */
export const UNREAD_CARDS = Object.freeze(
  AI_CARDS.map(([id, label, kind]) => ({
    configured: NEEDS_NO_KEY.has(id) ? true : null,
    monthToDate: null,
    calls: null,
    ...(id === 'foundry' ? { scopeId: 'foundry' } : {}),
    id,
    label,
    kind,
    ...(kind === 'prepaid' ? { credit: NO_CREDIT } : {}),
    ledger: NO_ROW,
  }))
);

export const EMPTY_AI_SUMMARY = Object.freeze({
  estimatedUsageThisMonthUsd: null,
  unpricedCallsThisMonth: null,
  monthlySubscriptionsKnownUsd: 0,
  subscriptionEntries: 0,
  subscriptionEntriesWithoutPrice: 0,
  subscriptionEntriesInOtherCurrency: 0,
});

/** What each service adds once it has been read, over the unread card. */
const READ = {
  anthropic: { configured: true, monthToDate: 1.7345, calls: 60, credit: ESTIMATED_CREDIT },
  elevenlabs: {
    configured: true,
    plan: 'creator',
    used: 8400,
    limit: 10000,
    left: 1600,
    percentLeft: 16,
    resetAt: '2026-11-26T00:00:00.000Z',
    error: null,
    monthToDate: 0,
    ledger: row('first-entry-elevenlabs', {
      name: 'ElevenLabs',
      plan: 'Example plan',
      priceKnown: true,
      amount: 7,
      monthlyEquivalent: 7,
      nextRenewal: '2026-11-26',
      daysUntilRenewal: 13,
      link: 'https://example.com/billing',
    }),
  },
  foundry: { monthToDate: 5.36, budget: 75, forecast: 10.6, note: 'Billed by Azure.' },
  perplexity: { ledger: row('first-entry-perplexity', { name: 'Perplexity' }) },
  'claude-subscription': {
    ledger: { ...NO_ROW, state: 'unclear', possibleItemIds: ['svc-a', 'svc-b'] },
  },
  'github-copilot': {
    ledger: row('first-entry-github-copilot', {
      plan: 'Example yearly',
      priceKnown: true,
      amount: 24,
      currency: 'EUR',
      cycle: 'annual',
      monthlyEquivalent: 2,
    }),
  },
  plaud: { configured: false },
  replicate: { configured: true, monthToDate: 0.4, budget: 10, images: 20, unitCostUsd: 0.02 },
  firecrawl: { configured: true, ledger: row('first-entry-firecrawl', { cycle: 'free' }) },
  openai: { configured: true, monthToDate: 0, calls: 0 },
  nvidia: { configured: true, monthToDate: 0, calls: 10 },
  gemini: { configured: true, monthToDate: 2.5, calls: 50 },
};

export const NEW_SUMMARY = Object.freeze({
  ...SUMMARY,
  ai: {
    ...SUMMARY.ai,
    providers: UNREAD_CARDS.map((card) => ({ ...card, ...READ[card.id] })),
    summary: {
      estimatedUsageThisMonthUsd: 4.2345,
      unpricedCallsThisMonth: 3,
      monthlySubscriptionsKnownUsd: 7,
      subscriptionEntries: 6,
      subscriptionEntriesWithoutPrice: 3,
      subscriptionEntriesInOtherCurrency: 1,
    },
  },
  services: {
    ...SUMMARY.services,
    items: [
      ...SUMMARY.services.items,
      { ...SUMMARY.services.items[0], id: 'svc-a', name: 'Claude example one' },
    ],
  },
});
