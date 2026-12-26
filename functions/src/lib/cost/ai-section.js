/**
 * cost/ai-section.js — the AI section as the page reads it: every service in
 * ai-services.js order, each with the figures of the stored snapshot and the
 * facts of its row in the owner's subscriptions ledger, plus a small summary.
 * Pure.
 *
 * TWO KINDS OF MONEY, NEVER ADDED TOGETHER. `monthToDate` and every field
 * named `estimated…` come from the site's own usage estimate. The `ledger`
 * block and every field named `…subscription…` come from what the owner typed.
 * Calls that a plan pays for (ElevenLabs credits) appear in both, so one total
 * of the two would count them twice; none is given.
 *
 * The cards are laid out here and not when the snapshot is stored, so a
 * snapshot stored by an older version, or none at all, still shows every
 * service, and a ledger edit shows at once.
 */
import { AI_SERVICES, assignLedgerRows } from './ai-services.js';
import { presentCredit } from './claude-credit.js';
import { CURRENCY, money } from './model.js';
import { LEDGER_NOTE, PREPAID_NOTE, SUBSCRIPTION_NOTE } from './ai.js';

const isCurrent = (row) => row.status !== 'cancelled';

/** Whether the owner has said what a row costs. An empty amount is not zero, unless the row says "free". */
export const isPriceKnown = (row) => row.amount !== null || row.cycle === 'free';

const NO_ROW = Object.freeze({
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
  possibleItemIds: Object.freeze([]),
});

/** One service's ledger facts: `matched`, `none`, or `unclear` when more than one row could be it. */
export function ledgerFacts({ rows, doubtful }) {
  const current = rows.filter(isCurrent);
  const candidates = current.length > 0 ? current : rows;
  const doubts = doubtful.filter(isCurrent);
  if (candidates.length !== 1) {
    const possible = candidates.length > 1 ? candidates : doubts;
    if (possible.length === 0) return { ...NO_ROW, possibleItemIds: [] };
    return { ...NO_ROW, state: 'unclear', possibleItemIds: possible.map((row) => row.id) };
  }
  const [row] = candidates;
  const priceKnown = isPriceKnown(row);
  return {
    state: 'matched',
    itemId: row.id,
    name: row.name,
    plan: row.plan || null,
    priceKnown,
    amount: row.amount,
    currency: row.currency,
    cycle: row.cycle,
    monthlyEquivalent: priceKnown ? row.monthlyEquivalent : null,
    nextRenewal: row.nextRenewal,
    daysUntilRenewal: row.daysUntilRenewal,
    autoRenew: row.autoRenew,
    status: row.status,
    link: row.link || null,
    possibleItemIds: [],
  };
}

/** The current rows the section is about: those of a card, and any other filed under AI. Each once. */
function sectionRows(items, assigned) {
  const ids = new Set([...assigned.values()].flatMap(({ rows, doubtful }) => [...rows, ...doubtful]).map((row) => row.id));
  return items.filter((row) => isCurrent(row) && (row.category === 'ai' || ids.has(row.id)));
}

function summarize(rows, ai, usageRead) {
  const priced = rows.filter(isPriceKnown);
  const inUsd = priced.filter((row) => row.currency === CURRENCY);
  return {
    estimatedUsageThisMonthUsd: usageRead ? ai.monthToDate.costUsd : null,
    unpricedCallsThisMonth: usageRead ? ai.monthToDate.unpricedCalls : null,
    monthlySubscriptionsKnownUsd: money(inUsd.reduce((sum, row) => sum + row.monthlyEquivalent, 0)),
    subscriptionEntries: rows.length,
    subscriptionEntriesWithoutPrice: rows.length - priced.length,
    subscriptionEntriesInOtherCurrency: priced.length - inUsd.length,
  };
}

/** A card for a service the stored snapshot knows nothing about. */
const unreadCard = (service) => ({
  configured: service.setting ? null : true,
  monthToDate: null,
  calls: null,
  ...(service.kind === 'subscription' ? { note: SUBSCRIPTION_NOTE } : {}),
  ...(service.kind === 'ledger' ? { note: LEDGER_NOTE } : {}),
  ...(service.scopeId ? { scopeId: service.scopeId } : {}),
});

/**
 * @param {object} args
 * @param {object} args.ai the section presentAi answered
 * @param {object[]} args.items presented ledger rows
 * @param {object|null} args.balance the typed Claude balance (settings.claudeBalance)
 * @param {object|null} args.reading the snapshot's claudeCredit
 * @param {boolean} args.usageRead whether the usage ledger was read for this snapshot
 */
export function layOutAiSection({ ai, items, balance, reading, usageRead }) {
  const stored = new Map((ai.providers || []).map((card) => [card.id, card]));
  const assigned = assignLedgerRows(items);
  const providers = AI_SERVICES.map((service) => ({
    ...(stored.get(service.id) ?? unreadCard(service)),
    id: service.id,
    label: service.label,
    kind: service.kind,
    ...(service.kind === 'prepaid' ? { note: PREPAID_NOTE, credit: presentCredit(balance, reading) } : {}),
    ledger: ledgerFacts(assigned.get(service.id)),
  }));
  return { ...ai, providers, summary: summarize(sectionRows(items, assigned), ai, usageRead) };
}
