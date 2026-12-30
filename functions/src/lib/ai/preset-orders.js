/**
 * preset-orders.js — the small rules the preset modules share (presets.js,
 * preset-preview.js, preset-history.js): what a task's order is without its
 * "never use" list, whether the Priority list is behind it, and the entry a
 * task has when the document says nothing. Free of I/O.
 */
import { AI_TASKS, defaultEntryFor } from './tasks.js';
import { DEFAULT_PRIORITY } from './select.js';

export const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** True when two values are written the same. */
export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A task's order as a preset holds it: the entry without its "never use" list. */
export function orderOf(entry) {
  if (entry?.mode !== 'custom') return { mode: entry?.mode || 'global' };
  return {
    mode: 'custom',
    chain: (entry.chain || []).map(({ provider, model }) => ({ provider, model: model ?? null })),
    thenGlobal: entry.thenGlobal !== false,
  };
}

/**
 * True when the Priority list is behind the task's order: always for a task
 * that follows the list or the recommendation, and for a chain of its own
 * when its "then the Priority list" is on.
 */
export const followsList = (entry) => entry?.mode !== 'custom' || entry.thenGlobal !== false;

/** A task's entry as it is in force: the stored one, or the one it ships with when the document says nothing. */
export const entryInForce = (selection, task) => selection.tasks[task] || defaultEntryFor(AI_TASKS[task]);

/** The Priority list of a document; the default order for a document with none, which is what it reads as. */
export const priorityOf = (selection) =>
  (selection.global?.priority?.length ? selection.global.priority : DEFAULT_PRIORITY).map(({ provider, model }) => ({
    provider,
    model: model ?? null,
  }));
