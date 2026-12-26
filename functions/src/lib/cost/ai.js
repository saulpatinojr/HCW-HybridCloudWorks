/**
 * cost/ai.js — what the site's AI has cost this month (ADR 0039), from the
 * three places that know:
 *
 *   - `ai_usage`, the ledger every model call writes a row to (ai/usage.js):
 *     an ESTIMATE from the cost table, never a provider invoice. Read for the
 *     month so far and for last month, grouped by provider and by what spent
 *     it (`source`).
 *   - ElevenLabs, which says how many credits the plan has left
 *     (listen-and-learn/speech/elevenlabs-account.js readSubscription).
 *   - The app's own image budget for Replicate (CONTENTFORGE_IMAGE_* in
 *     infra/functionapp.tf, enforced in triggers/ai-cover.js).
 *
 * Microsoft Foundry is billed by Azure and has its own resource-group budget,
 * so its card points at the Azure scope that carries it rather than reading
 * anything twice. Google, OpenAI and NVIDIA expose no balance to an ordinary
 * API key, so their cards show the ledger's estimate and say so. Anthropic
 * exposes none either; its credit left is estimated from the balance the owner
 * typed (claude-credit.js). Perplexity, the Claude subscription, GitHub
 * Copilot, Plaud and Firecrawl are known only from the owner's ledger, whose
 * facts ai-section.js puts on the cards.
 *
 * Every read here degrades on its own: ElevenLabs failing leaves the ledger
 * figures standing, and the card says what could not be read.
 */
import { USAGE_CONTAINER } from '../ai/usage.js';
import { storedFailure } from '../http/error-response.js';
import { readKey, KEYLESS_PROVIDERS } from '../ai/router.js';
import { IMAGE_PROVIDER } from '../triggers/ai-cover.js';
import { readSubscription } from '../listen-and-learn/speech/elevenlabs-account.js';
import { AI_SERVICES } from './ai-services.js';
import { readClaudeCredit } from './claude-credit.js';
import { money, monthOf, percent, previousMonthOf } from './model.js';

/** The provider cards, in the order the page shows them (ai-services.js). */
export const PROVIDER_CARDS = AI_SERVICES;

export const LEDGER_NOTE = 'This provider exposes no balance to the site; the figure is the site’s own estimate from its usage ledger.';
export const FOUNDRY_NOTE = 'Billed by Azure. Its resource-group budget is on the Cloud Spend tab.';
export const FREE_NOTE = 'Free, rate-limited tier: it bills nothing.';
export const PREPAID_NOTE =
  'Anthropic gives the site no way to read the balance. What is left is an estimate: the balance you typed, less what this site’s own calls have cost since.';
export const SUBSCRIPTION_NOTE = 'A subscription. Its plan and price are what you typed on the Services tab.';
export const IMAGE_COUNT_DEFAULT = 200;

/** First instant of `month` (YYYY-MM) and of the month after, as ISO. */
export function monthBounds(month) {
  const [y, m] = String(month).split('-').map(Number);
  return {
    since: new Date(Date.UTC(y, m - 1, 1)).toISOString(),
    until: new Date(Date.UTC(y, m, 1)).toISOString(),
  };
}

const hasKnownCost = (row) => row?.unpriced !== true && Number.isFinite(Number(row?.estimatedCostUsd));

/**
 * The ledger's rows for a month, totalled and grouped. Pure over the rows.
 *
 * @returns {{ costUsd: number, calls: number, unpricedCalls: number, tokens: number, byProvider: object[], bySource: object[] }}
 */
export function aggregateUsage(rows) {
  const byProvider = new Map();
  const bySource = new Map();
  const totals = emptyBucket();
  for (const row of rows || []) {
    const facts = rowFacts(row);
    addToBucket(totals, facts);
    addToBucket(bucketFor(byProvider, String(row?.provider || 'unknown')), facts);
    addToBucket(bucketFor(bySource, String(row?.source || 'ai:unspecified')), facts);
  }
  return {
    costUsd: money(totals.costUsd),
    calls: (rows || []).length,
    unpricedCalls: totals.unpricedCalls,
    tokens: totals.tokens,
    byProvider: presentBuckets(byProvider, 'provider'),
    bySource: presentBuckets(bySource, 'source'),
  };
}

const emptyBucket = () => ({ costUsd: 0, calls: 0, tokens: 0, unpricedCalls: 0 });

/** What one ledger row adds: its cost (0 when unpriced), its tokens, and whether it was priced. */
function rowFacts(row) {
  const priced = hasKnownCost(row);
  return {
    priced,
    cost: priced ? Number(row.estimatedCostUsd) : 0,
    tokens: Number(row?.totalTokens) || 0,
  };
}

function bucketFor(map, key) {
  if (!map.has(key)) map.set(key, emptyBucket());
  return map.get(key);
}

function addToBucket(bucket, { priced, cost, tokens }) {
  bucket.costUsd += cost;
  bucket.calls += 1;
  bucket.tokens += tokens;
  if (!priced) bucket.unpricedCalls += 1;
}

/** A grouped map as rows, dearest first, then busiest, then by name. */
function presentBuckets(map, key) {
  return [...map.entries()]
    .map(([name, bucket]) => ({ [key]: name, ...bucket, costUsd: money(bucket.costUsd) }))
    .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls || a[key].localeCompare(b[key]));
}

/** The fields one month's aggregation needs; the row's text fields never leave the store. */
const USAGE_QUERY =
  'SELECT c.provider, c.source, c.estimatedCostUsd, c.unpriced, c.totalTokens FROM c WHERE c.timestamp >= @since AND c.timestamp < @until';

async function readMonth(store, month) {
  const { since, until } = monthBounds(month);
  return store.queryDocs(USAGE_CONTAINER, USAGE_QUERY, [
    { name: '@since', value: since },
    { name: '@until', value: until },
  ]);
}

/** The image budget as the generators read it (triggers/ai-cover.js), from the environment. */
export function imageBudgetFrom(env) {
  const positive = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const cost = Number(env?.CONTENTFORGE_IMAGE_COST_USD);
  return {
    unitCostUsd: Number.isFinite(cost) && cost >= 0 ? cost : null,
    budget: positive(env?.CONTENTFORGE_IMAGE_MONTHLY_BUDGET_USD, 10),
    maxImages: positive(env?.CONTENTFORGE_IMAGE_MONTHLY_MAX, IMAGE_COUNT_DEFAULT),
  };
}

/**
 * The ElevenLabs card's figures, or `{ error }` when the account could not be
 * read. Reads nothing when the key is not configured.
 */
export async function readCredits({ env, fetchImpl, now }) {
  const key = readKey(env, 'ELEVENLABS_API_KEY');
  if (!key) return { configured: false, error: null };
  try {
    const sub = await readSubscription({ key, fetchImpl, now: () => now().getTime(), useCache: false });
    return {
      configured: true,
      plan: sub.tier,
      planStatus: sub.status,
      used: sub.creditsUsed,
      limit: sub.creditLimit,
      left: sub.creditsLeft,
      percentLeft: percent(sub.creditsLeft, sub.creditLimit),
      resetAt: sub.resetAt,
      error: null,
    };
  } catch (error) {
    // readSubscription's sentences are authored (elevenlabs-account.js, #945), so the door keeps them.
    return { configured: true, error: storedFailure(error, 'Could not read the ElevenLabs subscription.') };
  }
}

/** What each kind of provider card adds to the shared fields, by `card.kind`. */
const CARD_EXTRAS = {
  // Figures come from the Azure scope with this id (snapshot.js fills them in).
  'azure-budget': ({ card }) => ({ scopeId: card.scopeId, budget: null, forecast: null, note: FOUNDRY_NOTE }),
  credits: ({ credits }) => ({
    plan: credits.plan ?? null,
    planStatus: credits.planStatus ?? null,
    used: credits.used ?? null,
    limit: credits.limit ?? null,
    left: credits.left ?? null,
    percentLeft: credits.percentLeft ?? null,
    resetAt: credits.resetAt ?? null,
    error: credits.error,
  }),
  budget: ({ row, image, ledgerRow }) => ({
    budget: image.budget,
    images: ledgerRow(IMAGE_PROVIDER).calls,
    maxImages: image.maxImages,
    unitCostUsd: image.unitCostUsd,
    percentUsed: percent(row.costUsd, image.budget),
  }),
  free: () => ({ note: FREE_NOTE }),
  ledger: () => ({ note: LEDGER_NOTE }),
  prepaid: () => ({ note: PREPAID_NOTE }),
  // The site's usage estimate knows nothing about a subscription: null, not 0.
  subscription: () => ({ monthToDate: null, calls: null, note: SUBSCRIPTION_NOTE }),
};

/**
 * The AI section of the snapshot.
 *
 * @param {object} deps
 * @param {{ queryDocs: Function }} deps.store
 * @param {Record<string, string|undefined>} [deps.env]
 * @param {Function} [deps.fetchImpl]
 * @param {() => Date} [deps.now]
 * @param {Function} [deps.readCreditsImpl] test seam
 * @param {number|null} [deps.budgetUsd] the page's AI budget setting
 * @param {object|null} [deps.claudeBalance] the balance the owner typed (settings.claudeBalance)
 * @returns {Promise<{ ai: object, claudeCredit: object|null, sources: object[] }>}
 */
export async function readAiCosts({
  store,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  readCreditsImpl = readCredits,
  budgetUsd = null,
  claudeBalance = null,
}) {
  const at = now();
  const month = monthOf(at);
  const sources = [];
  let monthToDate = aggregateUsage([]);
  let previousMonth = null;
  try {
    const [thisMonth, lastMonth] = await Promise.all([
      readMonth(store, month),
      readMonth(store, previousMonthOf(month)),
    ]);
    monthToDate = aggregateUsage(thisMonth);
    const last = aggregateUsage(lastMonth);
    previousMonth = { costUsd: last.costUsd, calls: last.calls };
    sources.push({ id: 'ai-ledger', ok: true, error: null, readAt: at.toISOString() });
  } catch (error) {
    sources.push({
      id: 'ai-ledger',
      ok: false,
      error: `The AI usage ledger could not be read (${error?.code ?? 'error'}).`,
      readAt: at.toISOString(),
    });
  }

  const credits = await readCreditsImpl({ env, fetchImpl, now });
  sources.push({
    id: 'elevenlabs',
    ok: credits.error === null,
    error: credits.error,
    readAt: at.toISOString(),
    ...(credits.configured ? {} : { skipped: 'ELEVENLABS_API_KEY is not configured' }),
  });

  const claudeCredit = await readClaudeCredit({ store, balance: claudeBalance, at });
  if (claudeCredit) {
    sources.push({
      id: 'claude-credit',
      ok: !claudeCredit.failed,
      error: claudeCredit.failed ? 'The Claude spend since your balance could not be read.' : null,
      readAt: at.toISOString(),
    });
  }

  const image = imageBudgetFrom(env);
  const byProvider = new Map(monthToDate.byProvider.map((row) => [row.provider, row]));
  const ledgerRow = (id) => byProvider.get(id) ?? { costUsd: 0, calls: 0, tokens: 0, unpricedCalls: 0 };

  const providers = PROVIDER_CARDS.map((card) => {
    const row = ledgerRow(card.id);
    // A subscription the site holds no key for has nothing to configure here.
    const configured = card.setting
      ? readKey(env, card.setting) !== ''
      : card.kind === 'subscription' || KEYLESS_PROVIDERS.includes(card.id);
    const base = {
      id: card.id,
      label: card.label,
      kind: card.kind,
      configured,
      monthToDate: row.costUsd,
      calls: row.calls,
    };
    const extra = CARD_EXTRAS[card.kind] ?? CARD_EXTRAS.ledger;
    return { ...base, ...extra({ card, row, credits, image, ledgerRow }) };
  });

  return {
    ai: { monthToDate, previousMonth, budgetUsd, providers },
    claudeCredit,
    sources,
  };
}
