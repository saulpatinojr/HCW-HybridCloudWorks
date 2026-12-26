/**
 * cost/agent-view.js — what an agent key may not see of the prepaid Claude
 * credit (owner decision 2026-12-26): the balance the owner typed, what is
 * left of it, and what was spent since. An agent has no use for it, and how
 * much money sits in an account is the owner's business. Everything else on
 * the Cost page stays as it was under the key's Platform switch.
 *
 * The credit shows in four places, and each asks this file: the summary's
 * card and signals, the settings, the Dashboard's cost items
 * (decision-center.js) and the alert log (alerts/handlers.js). A person is
 * never filtered.
 */
import { isAgentUser } from '../agent-content/agent-keys.js';
import { CREDIT_TITLE } from './claude-credit.js';
import { COST_SOURCE } from './watch.js';

/** A signal about the credit: `<card>:credit:<level>:<when the balance was typed>` (signals.js). */
const CREDIT_SIGNAL_ID = /^(?:cost:)?[a-z0-9-]+:credit:/;
const isCreditId = (item) => CREDIT_SIGNAL_ID.test(String(item?.id ?? ''));

/** The Cost source's id on the Dashboard (decision-center/sources.js). */
const DASHBOARD_SOURCE = 'cost';

const settingsWithoutCredit = ({ claudeBalance: _balance, ...settings }) => settings;

/** The settings as this caller may see them. */
export const settingsFor = (user, settings) => (isAgentUser(user) ? settingsWithoutCredit(settings) : settings);

/** The summary as this caller may see it. */
export function summaryFor(user, summary) {
  if (!isAgentUser(user)) return summary;
  return {
    ...summary,
    ai: { ...summary.ai, providers: summary.ai.providers.map(({ credit: _credit, ...card }) => card) },
    signals: summary.signals.filter((signal) => !isCreditId(signal)),
    sources: summary.sources.filter((source) => source.id !== 'claude-credit'),
    settings: settingsWithoutCredit(summary.settings),
  };
}

/** The Dashboard's items and each source's count without the ones about the credit, for an agent key. */
export function decisionsFor(user, { items, sources }) {
  if (!isAgentUser(user)) return { items, sources };
  const kept = items.filter((item) => !isCreditId(item));
  const hidden = items.length - kept.length;
  return {
    items: kept,
    sources: sources.map((row) => (row.id === DASHBOARD_SOURCE ? { ...row, count: row.count - hidden } : row)),
  };
}

/** Whether a logged alert is about the credit and the caller is an agent key. Anywhere in the title: one sent again starts "Sent again:". */
export const isHiddenCreditAlert = (user, alert) =>
  isAgentUser(user) && alert?.source === COST_SOURCE && String(alert?.title ?? '').includes(CREDIT_TITLE);
