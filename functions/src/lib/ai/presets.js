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
 * lib/admin-integrations/ai-presets.js.
 */
import { AI_TASKS, TASK_NAMES, defaultEntryFor, isMediaTask } from './tasks.js';
import { selectChain, DEFAULT_PRIORITY } from './select.js';
import { normalizeSelection, validateSelection } from './selection.js';
import { groupOfTask } from './task-groups.js';

/** The most presets the owner can save, and the most earlier documents kept for undo. */
export const MAX_CUSTOM_PRESETS = 20;
export const MAX_HISTORY = 20;
export const PRESET_NAME_MAX = 60;

/** What made a change, on its history row. Fixed words; the label beside it is the owner's own. */
export const CHANGE_KINDS = Object.freeze(['edit', 'group', 'preset', 'undo']);
const CHANGE_LABEL_MAX = 80;

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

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
const entryInForce = (selection, task) => selection.tasks[task] || defaultEntryFor(AI_TASKS[task]);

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

/** The Priority list of a document; the default order for a document with none, which is what it reads as. */
const priorityOf = (selection) =>
  (selection.global?.priority?.length ? selection.global.priority : DEFAULT_PRIORITY).map(({ provider, model }) => ({
    provider,
    model: model ?? null,
  }));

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

/** A chain as the preview shows it: who, and which model (null is the provider's own default). */
const stepsOf = (chain, media) =>
  chain.map(({ provider, model, modalityModel }) => ({
    provider,
    model: model || (media ? modalityModel : null) || null,
  }));

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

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

/** What made a change, cleaned for its history row: a fixed kind and a short label. */
export function cleanChange(raw) {
  const base = isPlainObject(raw) ? raw : {};
  const kind = CHANGE_KINDS.includes(base.kind) ? base.kind : 'edit';
  return { kind, label: cleanName(base.label).slice(0, CHANGE_LABEL_MAX) };
}

/** The part of a document a history row keeps: the choices, and when and by whom they were saved. */
export const keptSelection = (selection) => {
  const { global, tasks, updatedAt, updatedBy } = normalizeSelection(selection);
  return { global, tasks, updatedAt, updatedBy };
};

/**
 * True when two documents make the same choices, whatever order their tasks
 * are written in. A task's shipped order written out is the same choice as
 * no entry for it.
 */
export const sameChoices = (a, b) => {
  const [one, two] = [normalizeSelection(a), normalizeSelection(b)];
  return (
    same(one.global, two.global) &&
    TASK_NAMES.every((task) => same(entryInForce(one, task), entryInForce(two, task)))
  );
};

/**
 * The history with one more row at its head: the document that was in force
 * until `at`, who replaced it and with what. Bounded, newest first.
 */
export function withHistoryRow(history, { id, at, by, change, previous }) {
  const row = { id, at, by, ...cleanChange(change), selection: keptSelection(previous) };
  return [row, ...history].slice(0, MAX_HISTORY);
}

/** A stored history row read back, or null for anything that is not one. */
export function cleanHistoryRow(raw) {
  if (!isPlainObject(raw) || typeof raw.id !== 'string' || !isPlainObject(raw.selection)) return null;
  return {
    id: raw.id,
    at: typeof raw.at === 'string' ? raw.at : null,
    by: typeof raw.by === 'string' ? raw.by : null,
    ...cleanChange(raw),
    selection: keptSelection(raw.selection),
  };
}

/** The public face of a history row: when, who and what replaced it. Never the document. */
export const historyView = ({ id, at, by, kind, label }) => ({ id, at, by, kind, label });

/** The document an undo stores: the kept choices, exactly, as a version 2 document. */
export const restoredSelection = (row) => ({
  version: 2,
  global: { priority: priorityOf(row.selection) },
  tasks: row.selection.tasks,
});
