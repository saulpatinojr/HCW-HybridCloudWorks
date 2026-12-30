/**
 * One provider order for a whole group of tasks: the pure rules.
 *
 * A group order is a shortcut for editing each task's chain by hand. For
 * every task of the group it writes the entry the Custom mode's editor would
 * write (`mode: custom`, a chain, "then the Priority list"), and the group is
 * saved in one request, as the whole document, through the route every other
 * save on this tab uses. Nothing here is a new kind of choice.
 *
 * WHAT IT KEEPS FOR EACH TASK:
 *   - Only the providers the task's own editor offers (`chainProvidersFor`:
 *     what the provider can do, and the task's lock when it has one). A
 *     provider of the order that cannot serve a task is left out for that
 *     task, and the page says so. The server checks the document again, and
 *     the resolver decides every call.
 *   - The model the task already names for a provider. Where it names none,
 *     the model the site recommends for the task when that provider is the
 *     recommended one, else the provider's own default.
 *   - The task's "never use" ticks.
 * A task none of the order's providers can serve is not changed at all.
 *
 * "THEN THE PRIORITY LIST" IS NEVER TURNED OFF UNSEEN. The switch starts on
 * when any task of the group has the list behind its order today
 * (`groupFollowsList`), and every line of the plan says whether the list
 * follows, and says so plainly when a task that had it would lose it.
 */

/** True when the Priority list is behind at least one connected task of the group today. */
export const groupFollowsList = (rows) =>
  rows.some(([, resolved]) => !resolved?.planned && followsList(resolved?.entry));
import { chainInWords, followsList } from './providerLabels';
import {
  MAX_CHAIN,
  chainProvidersFor,
  draftEntry,
  providerLabel,
  withTaskEntry,
} from './selectionModel';

/** The providers a group's order may name: every provider at least one of its tasks can use, in the cards' order. */
export function groupProviders(rows, providers = [], availability = {}) {
  const seen = new Map();
  for (const [, resolved] of rows) {
    if (resolved?.planned) continue;
    for (const provider of chainProvidersFor(resolved, providers, availability)) {
      if (!seen.has(provider.id)) seen.set(provider.id, provider);
    }
  }
  return [...seen.values()];
}

/** The model a task's step gets for a provider (header). */
function modelFor(resolved, provider) {
  const named = (resolved.entry?.chain || []).find((step) => step.provider === provider)?.model;
  if (named) return named;
  return resolved.recommended?.provider === provider ? resolved.recommended.model : null;
}

/**
 * What the order would store for one task: `{ entry }` with the providers
 * left out for it, or `{ entry: null }` when the task is not changed.
 */
function planForTask(resolved, order, thenGlobal, providers, availability) {
  if (resolved.planned) return { entry: null, leftOut: [], unchanged: 'planned' };
  // Whether the Priority list is behind this task's order today.
  const hadList = followsList(resolved.entry);
  const usable = new Set(chainProvidersFor(resolved, providers, availability).map((p) => p.id));
  const kept = order.filter((id) => usable.has(id)).slice(0, MAX_CHAIN);
  const leftOut = order.filter((id) => !kept.includes(id));
  if (kept.length === 0) return { entry: null, leftOut, unchanged: 'no-provider', hadList };
  const entry = {
    ...draftEntry(resolved.entry),
    mode: 'custom',
    chain: kept.map((provider) => ({ provider, model: modelFor(resolved, provider) })),
    thenGlobal,
  };
  return { entry, leftOut, unchanged: null, hadList };
}

/**
 * The plan for a group: one line per task, in the group's order.
 *
 * @param {Array<[string, object]>} rows  the group's `[task, resolved]` rows
 * @param {string[]} order  provider ids, first choice first
 * @param {boolean} thenGlobal  whether the Priority list follows each chain
 */
export function groupOrderPlan(rows, order, thenGlobal, providers = [], availability = {}) {
  return rows.map(([task, resolved]) => ({
    task,
    label: resolved.label || task,
    ...planForTask(resolved, order, thenGlobal, providers, availability),
  }));
}

/** The document with every changed task of a plan written on it. */
export function withGroupOrder(selection, plan) {
  return plan
    .filter((line) => line.entry)
    .reduce((doc, line) => withTaskEntry(doc, line.task, line.entry), selection);
}

/** How many tasks a plan would change. */
export const changedCount = (plan) => plan.filter((line) => line.entry).length;

/** Whether the Priority list follows a changed task's new order, and when it had it and loses it. */
function listWords(line) {
  if (line.entry.thenGlobal) return ' Then the Priority list.';
  return line.hadList
    ? ' The Priority list is behind it today and would no longer follow.'
    : ' No Priority list behind it.';
}

/** One plan line as the sentence the page shows under the order. */
export function planLineWords(line, providers = []) {
  if (line.unchanged === 'planned') return 'Not connected yet, so it is not changed.';
  if (line.unchanged === 'no-provider') {
    return 'Not changed: none of these providers can serve it.';
  }
  const names = line.leftOut.map((id) => providerLabel(id, providers));
  const left = names.length ? ` Left out for this task: ${names.join(', ')}.` : '';
  return `${chainInWords(line.entry.chain, providers)}.${listWords(line)}${left}`;
}

/** The order with a provider added at the end, moved by `delta`, or removed. */
export const ORDER_CHANGES = {
  add: (order, { provider }) => (order.includes(provider) ? order : [...order, provider]),
  remove: (order, { provider }) => order.filter((id) => id !== provider),
  move: (order, { provider, delta }) => {
    const from = order.indexOf(provider);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= order.length) return order;
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  },
};

export function changeOrder(order, change) {
  const apply = ORDER_CHANGES[change.type];
  return apply ? apply(order, change) : order;
}
