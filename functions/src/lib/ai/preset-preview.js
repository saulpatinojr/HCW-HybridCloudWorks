/**
 * preset-preview.js — what a change to the AI choices would do, before it is
 * stored (presets.js header). For every connected task: the order the
 * resolver gives today and the order it would give after, whether the task
 * would lose a backup step, and the sentences a save would be refused with.
 * The resolver's own answers, so the preview cannot disagree with what a
 * call would then do. Free of I/O.
 */
import { AI_TASKS, TASK_NAMES, isMediaTask } from './tasks.js';
import { selectChain } from './select.js';
import { normalizeSelection, validateSelection } from './selection.js';
import { groupOfTask } from './task-groups.js';
import { entryInForce, followsList, same } from './preset-orders.js';

/** A chain as the preview shows it: who, and which model (null is the provider's own default). */
const stepsOf = (chain, media) =>
  chain.map(({ provider, model, modalityModel }) => ({
    provider,
    model: model || (media ? modalityModel : null) || null,
  }));

/**
 * What a change would take away from one task, or null: the providers that
 * can answer it today and could not after (`providers`), and whether the
 * Priority list would stop following its order (`list`). Read from the
 * resolver's two answers and the two entries, so it holds whatever made the
 * change: a preset, a saved preset or an undo.
 */
function removedBy(entries, steps) {
  const after = new Set(steps.after.map((step) => step.provider));
  const providers = steps.before.map((step) => step.provider).filter((provider) => !after.has(provider));
  const list = followsList(entries.before) && !followsList(entries.after);
  return providers.length || list ? { providers, list } : null;
}

/** One task's line of a preview: the order today, the order after, and what holds it. */
function previewRow(task, { current, next, kept, resolve }) {
  const def = AI_TASKS[task];
  const media = isMediaTask(def);
  const before = resolve(task, current);
  const after = resolve(task, next);
  const steps = { before: stepsOf(before.chain, media), after: stepsOf(after.chain, media) };
  // An entry that says what the task ships with is the same choice as no entry.
  const entries = { before: entryInForce(current, task), after: entryInForce(next, task) };
  return {
    task,
    label: def.label,
    group: groupOfTask(task)?.id || null,
    ...steps,
    changed: !same(entries.before, entries.after) || !same(steps.before, steps.after),
    // A backup step this change would take away (header). Null when it takes none.
    removes: removedBy(entries, steps),
    kept: kept[task] || null,
    // The task's lock, when it has one: the page says the order is held by it.
    only: Array.isArray(def.only) ? [...def.only] : null,
    // Steps the new order names that a lock or a missing ability turns away.
    turnedAway: after.rejected
      .filter((r) => r.selection === 'custom' && ['policy', 'capability'].includes(r.code))
      .map(({ provider, why }) => ({ provider, why })),
  };
}

/**
 * The preview of a change: for every connected task, the order the resolver
 * gives today and the order it would give after, beside the Priority list
 * before and after, and the sentences a save would be refused with (empty
 * when it would be accepted). The resolver's own answers, so the preview
 * cannot disagree with what a call would then do.
 *
 * @param {{ current: object, next: object, kept?: object, catalog: object|null,
 *           availability: { keyed: string[], enabled: string[] } }} args
 */
export function previewChange({ current, next, kept = {}, catalog = null, availability }) {
  const now = normalizeSelection(current);
  const then = normalizeSelection(next);
  const can = availability || { keyed: [], enabled: [] };
  const resolve = (task, selection) => selectChain({ task, selection, catalog, availability: can });
  const tasks = TASK_NAMES.filter((task) => !AI_TASKS[task].planned).map((task) =>
    previewRow(task, { current: now, next: then, kept, resolve })
  );
  const priority = { before: now.global.priority, after: then.global.priority };
  return {
    tasks,
    priority: { ...priority, changed: !same(priority.before, priority.after) },
    changed: tasks.filter((row) => row.changed).length,
    // How many tasks would lose a backup step; the page says so above the list.
    removesFallback: tasks.filter((row) => row.removes).length,
    errors: validateSelection({ ...then, updatedAt: null }, { availability, catalog }),
  };
}
