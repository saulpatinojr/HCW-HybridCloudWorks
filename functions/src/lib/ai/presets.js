/**
 * presets.js — named sets of AI choices, the preview of a change, and the
 * history that lets a change be undone.
 *
 * A PRESET IS A FASTER WAY TO MAKE CHOICES THE PAGE ALREADY OFFERS. Applying
 * one writes the same selection document the Tasks tab writes (selection.js),
 * held to the same rules by the same check (validateSelection), and the
 * resolver (select.js) reads the result like any other save. Nothing here
 * decides which provider may serve a task: the locks stay in the resolver and
 * in the task table, and a preset that names a provider a lock refuses is
 * shown in the preview as turned away, exactly as a hand edit would be.
 *
 * WHAT A PRESET HOLDS: an order for some or all tasks (`mode`, and for a
 * chain of its own `chain` and `thenGlobal`), and optionally the Priority
 * list. `null` for a task means "the order the site ships with", and it is
 * stored as that order written out, never as a missing entry: the Tasks tab
 * leaves a task out of its save to mean "follow the Priority list", and the
 * save can only tell that from "say nothing" when the task had an entry
 * (claude-first.js savedSelection). A task the preset does not name is left
 * as it is.
 *
 * A BUILT-IN PRESET NEVER TAKES A BACKUP STEP AWAY BY ITSELF. Where a task
 * has the Priority list behind its own order today, "Site defaults" and
 * "Backup first" keep it there. And whatever makes a change (a saved preset,
 * an undo), the preview marks every task that would lose a provider it can
 * reach today, or the Priority list behind its order, so it is seen before
 * anything is stored.
 *
 * WHAT A PRESET NEVER CHANGES: a task's "never use" list (`exclude`). Those
 * ticks are the owner's off switch for one task, and they stay where they
 * are whatever is applied. Undo puts back the whole earlier document, the
 * ticks included.
 *
 * THE BUILT-IN PRESETS ARE WORKED OUT FROM THE TASK TABLE (tasks.js), not
 * typed here as lists of models. So when a task's shipped order changes in
 * the table, "Site defaults" follows by itself, and applying it is how the
 * saved choices catch up: one press, no code change to the saved document.
 *
 * Free of I/O: everything it reads is an argument. The routes are in
 * lib/admin-integrations/ai-presets.js; the preview is preset-preview.js
 * and the undo history preset-history.js.
 */
import { AI_TASKS, TASK_NAMES, defaultEntryFor, isMediaTask } from './tasks.js';
import { normalizeSelection } from './selection.js';
import { entryInForce, followsList, isPlainObject, orderOf, priorityOf } from './preset-orders.js';

// The preview of a change and the undo history are their own modules; they
// are exported from here too, so a caller imports presets from one place.
export { followsList, orderOf } from './preset-orders.js';
export { previewChange } from './preset-preview.js';
export {
  CHANGE_KINDS,
  MAX_HISTORY,
  cleanChange,
  cleanHistoryRow,
  historyView,
  keptSelection,
  restoredSelection,
  sameChoices,
  withHistoryRow,
} from './preset-history.js';

/** The most presets the owner can save. */
export const MAX_CUSTOM_PRESETS = 20;
export const PRESET_NAME_MAX = 60;

/** "Site defaults": the task's shipped order, written out, with the Priority list kept behind it where it is today. */
function siteDefault(def, now) {
  const shipped = defaultEntryFor(def);
  return { order: shipped.mode === 'custom' ? { ...shipped, thenGlobal: followsList(now) } : shipped };
}

/** "Backup first": the task's shipped order, turned round, with the Priority list kept behind it where it is today. */
function backupFirst(def, now) {
  const chain = def.defaultChain;
  if (!Array.isArray(chain) || chain.length < 2) return { kept: { code: 'one-provider' } };
  const turned = [...chain].reverse().map(({ provider, model }) => ({ provider, model }));
  return { order: { mode: 'custom', chain: turned, thenGlobal: followsList(now) } };
}

/** "Follow the Priority list": every chat task that is free to follow it. */
function followTheList(def) {
  if (def.planned) return { kept: { code: 'planned' } };
  if (isMediaTask(def)) return { kept: { code: 'media' } };
  if (Array.isArray(def.only)) return { kept: { code: 'locked', only: [...def.only] } };
  return { order: { mode: 'global' } };
}

/**
 * The presets the site ships. Each is a rule over one task's own row of the
 * task table and the entry the task has today, answering the order to set
 * or why the task is left alone.
 */
export const BUILT_IN_PRESETS = Object.freeze([
  Object.freeze({
    id: 'site-defaults',
    name: 'Site defaults',
    about:
      'Every task goes back to the order the site ships with: Claude first with its backup behind it, and each locked task on its own provider. A task that has the Priority list behind its order today keeps it. Use it after an update that changed the recommended models.',
    orderFor: siteDefault,
  }),
  Object.freeze({
    id: 'backup-first',
    name: 'Backup first',
    about:
      'For a day Claude is down or out of credit: every task that has a backup asks the backup first and Claude second. A task that has the Priority list behind its order today keeps it, and a task with one provider stays as it is.',
    orderFor: backupFirst,
  }),
  Object.freeze({
    id: 'priority-list',
    name: 'Follow the Priority list',
    about:
      'Every writing and checking task follows the Priority list on the AI services tab, so one list decides the order. Locked tasks, and the audio and image tasks, keep their own order.',
    orderFor: followTheList,
  }),
]);

const builtIn = (id) => BUILT_IN_PRESETS.find((preset) => preset.id === id) || null;

/** A built-in preset's orders and the tasks it leaves alone, over the whole task table and the document in force. */
function builtInOrders(preset, current) {
  const orders = {};
  const kept = {};
  for (const task of TASK_NAMES) {
    const answer = preset.orderFor(AI_TASKS[task], entryInForce(current, task));
    if (answer.kept) kept[task] = answer.kept;
    else orders[task] = answer.order;
  }
  return { orders, kept, global: null };
}

/**
 * A saved preset as it is stored, read back through the selection
 * document's own normaliser, so a provider or task that has left the code
 * since is dropped and never breaks an apply. Null for anything that is not
 * a preset.
 */
export function cleanStoredPreset(raw) {
  if (!isPlainObject(raw) || typeof raw.id !== 'string' || !isPlainObject(raw.tasks)) return null;
  const name = cleanName(raw.name);
  if (!name || builtIn(raw.id)) return null;
  const named = Object.fromEntries(Object.entries(raw.tasks).filter(([, order]) => isPlainObject(order)));
  const normal = normalizeSelection({ version: 2, global: raw.global, tasks: named });
  const tasks = {};
  for (const task of TASK_NAMES) {
    if (!Object.hasOwn(raw.tasks, task)) continue;
    tasks[task] = normal.tasks[task] ? orderOf(normal.tasks[task]) : null;
  }
  return {
    id: raw.id,
    name,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : null,
    global: normal.global.priority.length ? normal.global : null,
    tasks,
  };
}

/** A preset's name as it is kept: one line, trimmed, or '' when it has none. */
export function cleanName(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, PRESET_NAME_MAX);
}

/** Why a name cannot be used for a new preset, or null. */
export function nameError(name, stored) {
  if (!name) return `A preset needs a name, at most ${PRESET_NAME_MAX} characters.`;
  const taken = [...BUILT_IN_PRESETS, ...stored].some((preset) => preset.name.toLowerCase() === name.toLowerCase());
  if (taken) return `There is already a preset called "${name}". Choose another name, or delete that one first.`;
  if (stored.length >= MAX_CUSTOM_PRESETS) {
    return `At most ${MAX_CUSTOM_PRESETS} saved presets are kept. Delete one first.`;
  }
  return null;
}

/**
 * A new saved preset from the document in force: every task's order as it
 * is now (`null` where the document says nothing, which is the shipped
 * order), and the Priority list.
 */
export function presetFromSelection(selection, { id, name, at, by }) {
  const current = normalizeSelection(selection);
  const tasks = Object.fromEntries(
    TASK_NAMES.map((task) => [task, current.tasks[task] ? orderOf(current.tasks[task]) : null])
  );
  return {
    id,
    name,
    createdAt: at,
    createdBy: by,
    global: { priority: priorityOf(current) },
    tasks,
  };
}

/**
 * One task's entry after a preset: the new order with the task's "never use"
 * list kept. `null` (a saved preset's "the shipped order") is written out as
 * that order, never as a missing entry (header).
 */
function entryWith(task, order, exclude) {
  const keeps = Array.isArray(exclude) && exclude.length ? { exclude: [...exclude] } : {};
  return { ...(order || defaultEntryFor(AI_TASKS[task])), ...keeps };
}

/** The document in force with a set of orders, and optionally a Priority list, put on it. */
function withOrders(current, orders, global) {
  const tasks = {};
  for (const task of TASK_NAMES) {
    const now = current.tasks[task];
    const entry = Object.hasOwn(orders, task) ? entryWith(task, orders[task], now?.exclude) : now;
    // A preset writes an entry and never removes one; only a task it does
    // not name, with no entry today, stays without.
    if (entry) tasks[task] = entry;
  }
  return { version: 2, global: { priority: priorityOf(global ? { global } : current) }, tasks };
}

/** The public face of a preset: what the page lists. Never its orders. */
export const presetView = (preset) => ({
  id: preset.id,
  name: preset.name,
  about: preset.about || '',
  builtIn: Boolean(builtIn(preset.id)),
  createdAt: preset.createdAt || null,
  createdBy: preset.createdBy || null,
});

/** The preset for an id among the built-in ones and the saved ones, or null. */
export function findPreset(id, stored) {
  return builtIn(id) || stored.find((preset) => preset.id === id) || null;
}

/**
 * What applying a preset would store: the next document, and the tasks a
 * built-in preset leaves alone with the reason for each.
 *
 * @param {object} preset  a built-in preset or a cleaned saved one
 * @param {object} selection  the document in force
 * @returns {{ next: object, kept: Record<string, { code: string, only?: string[] }> }}
 */
export function applyPreset(preset, selection) {
  const current = normalizeSelection(selection);
  const { orders, kept, global } = builtIn(preset.id)
    ? builtInOrders(preset, current)
    : { orders: preset.tasks, kept: {}, global: preset.global };
  return { next: withOrders(current, orders, global), kept };
}
