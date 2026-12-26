/**
 * cost/claude-credit.js — how much of the prepaid Claude credit is left, as
 * an estimate.
 *
 * Anthropic gives an API key no way to read the account's balance. So the
 * owner types what the billing page showed and on which day, and this file
 * takes off what the site's own usage ledger (`ai_usage`, provider
 * `anthropic`) says was spent since.
 *
 * SINCE WHEN. The owner gives a day, not a time:
 *   - today (UTC)     counted from the moment it was saved, because the owner
 *                     has just read it off the page
 *   - an earlier day  counted from 00:00 UTC of that day. Some of that day's
 *                     calls may already be in the balance, so the estimate can
 *                     be a little low. It is never too high for that reason,
 *                     which is the safe side for a warning.
 * `typedAt` is when it was saved, so a warning can tell one typed balance from
 * the next even when both are for the same day.
 * Saving the same amount and day again changes nothing, so saving another
 * setting on the same form does not restart the count.
 *
 * WHAT IT CANNOT SEE. Use of the account outside this site, credit added
 * since, and the price of two kinds of call: one whose model has no known
 * price, and one we stopped waiting for (`timedOut` in the usage row), which
 * Claude bills without telling us how much. Those calls are counted and shown
 * (`unpricedCallsSince`), so the real balance is lower by what they cost.
 */
import { USAGE_CONTAINER } from '../ai/usage.js';
import { dateOnly, money, parseDateOnly, percent } from './model.js';

export const CLAUDE_PROVIDER = 'anthropic';
export const CLAUDE_BILLING_URL = 'https://platform.claude.com/spending/billing';
/** How every signal about the credit begins; agent-view.js finds the alerts by it. */
export const CREDIT_TITLE = 'Claude credit';

/** When to warn that the credit runs low, in percent left. */
export const CREDIT_WARNING_PERCENT = 20;
export const CREDIT_CRITICAL_PERCENT = 5;
export const MAX_BALANCE_USD = 1_000_000;
/** The first day a balance may be from. */
const EARLIEST_DAY = '2020-01-01';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isEmpty = (value) => value === undefined || value === null || value === '';
const isAmount = (n) => Number.isFinite(n) && n >= 0 && n <= MAX_BALANCE_USD;
const isDay = (value) => typeof value === 'string' && parseDateOnly(value) !== null && value >= EARLIEST_DAY;
const startOfDay = (date) => `${date}T00:00:00.000Z`;

/** The stored balance, or null when there is none or it was edited into something unusable. */
export function storedBalance(value) {
  if (!isObject(value) || typeof value.amountUsd !== 'number' || !isAmount(value.amountUsd) || !isDay(value.date)) return null;
  const instant = (text, fallback) => {
    const ms = Date.parse(text || '');
    return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
  };
  const countedFrom = instant(value.countedFrom, startOfDay(value.date));
  return {
    amountUsd: money(value.amountUsd),
    date: value.date,
    countedFrom,
    typedAt: instant(value.typedAt, countedFrom),
  };
}

/**
 * The balance as the page sends it: null (or both fields empty) for none, or
 * `{ amountUsd, date }`. A `countedFrom` or `typedAt` that came with it is
 * ignored: the server decides them.
 *
 * @param {unknown} value
 * @param {{ at: Date, current: object|null, fail: (message: string) => never }} context
 */
export function balanceFromPage(value, { at, current, fail }) {
  if (isEmpty(value)) return null;
  if (!isObject(value)) fail('claudeBalance must be an amount and a date, or empty');
  const unknown = Object.keys(value).filter((key) => !['amountUsd', 'date', 'countedFrom', 'typedAt'].includes(key));
  if (unknown.length > 0) fail('claudeBalance takes amountUsd and date only');
  if (isEmpty(value.amountUsd) && isEmpty(value.date)) return null;
  const amount = ['number', 'string'].includes(typeof value.amountUsd) && !isEmpty(value.amountUsd) ? Number(value.amountUsd) : NaN;
  if (!isAmount(amount)) fail(`claudeBalance.amountUsd must be a number from 0 to ${MAX_BALANCE_USD}`);
  if (!isDay(value.date)) fail('claudeBalance.date must be a real date as YYYY-MM-DD');
  const today = dateOnly(at);
  if (value.date > today) fail(`claudeBalance.date cannot be after today (${today}, UTC)`);
  const amountUsd = money(amount);
  if (current && current.amountUsd === amountUsd && current.date === value.date) return current;
  const typedAt = at.toISOString();
  return { amountUsd, date: value.date, countedFrom: value.date === today ? typedAt : startOfDay(value.date), typedAt };
}

const SPEND_QUERY =
  'SELECT c.estimatedCostUsd, c.unpriced FROM c WHERE c.provider = @provider AND c.timestamp >= @since';

/**
 * What the site has spent on Claude since `balance.countedFrom`. Throws when
 * the ledger cannot be read.
 */
export async function readClaudeSpend({ store, balance, at }) {
  const rows = await store.queryDocs(USAGE_CONTAINER, SPEND_QUERY, [
    { name: '@provider', value: CLAUDE_PROVIDER },
    { name: '@since', value: balance.countedFrom },
  ]);
  const priced = rows.filter((row) => row?.unpriced !== true && Number.isFinite(Number(row?.estimatedCostUsd)));
  return {
    countedFrom: balance.countedFrom,
    spentUsd: money(priced.reduce((sum, row) => sum + Number(row.estimatedCostUsd), 0)),
    calls: rows.length,
    unpricedCalls: rows.length - priced.length,
    readAt: at.toISOString(),
    failed: false,
  };
}

/** The reading for a snapshot: null when no balance was typed, `failed` when the ledger could not be read. */
export async function readClaudeCredit({ store, balance, at }) {
  if (!balance) return null;
  try {
    return await readClaudeSpend({ store, balance, at });
  } catch {
    return { countedFrom: balance.countedFrom, readAt: null, failed: true };
  }
}

/** Whether a stored reading holds figures for this balance. */
export const isReadingFor = (reading, balance) =>
  Boolean(reading?.readAt) && Boolean(balance) && reading.countedFrom === balance.countedFrom;

/**
 * A failed reading keeps the last good figures for the same balance. Without
 * this a low-credit warning would vanish on one bad read and be sent again
 * after the next good one.
 */
export function keepLastReading(next, previous) {
  if (!next?.failed || previous?.countedFrom !== next.countedFrom || !previous?.readAt) return next ?? null;
  return { ...previous, failed: true };
}

/** The `credit` block of the Claude card. */
export function presentCredit(balance, reading) {
  const base = {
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
    billingUrl: CLAUDE_BILLING_URL,
  };
  if (!balance) return base;
  const typed = {
    ...base,
    balanceUsd: balance.amountUsd,
    balanceDate: balance.date,
    countedFrom: balance.countedFrom,
    typedAt: balance.typedAt,
  };
  if (!isReadingFor(reading, balance)) {
    const lastReadFailed = reading?.failed === true && reading.countedFrom === balance.countedFrom;
    return { ...typed, state: 'not-read-yet', lastReadFailed };
  }
  const left = money(Math.max(0, balance.amountUsd - reading.spentUsd));
  return {
    ...typed,
    state: 'estimated',
    estimatedSpentSinceUsd: reading.spentUsd,
    estimatedLeftUsd: left,
    // A typed balance of 0 has nothing left, which percent() cannot say.
    percentLeft: percent(left, balance.amountUsd) ?? 0,
    callsSince: reading.calls,
    unpricedCallsSince: reading.unpricedCalls,
    readAt: reading.readAt,
    lastReadFailed: reading.failed === true,
  };
}

/** The level a card's credit has fallen to, or null: enough is left, or it is not known. */
export function lowCreditLevel(credit) {
  if (credit?.state !== 'estimated') return null;
  if (credit.percentLeft <= CREDIT_CRITICAL_PERCENT) return { percent: CREDIT_CRITICAL_PERCENT, severity: 'critical' };
  if (credit.percentLeft <= CREDIT_WARNING_PERCENT) return { percent: CREDIT_WARNING_PERCENT, severity: 'warning' };
  return null;
}
