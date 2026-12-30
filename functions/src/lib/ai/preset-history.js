/**
 * preset-history.js — the earlier versions of the AI choices kept for undo
 * (presets.js header): what a history row holds, how the list is bounded,
 * and the document an undo stores. A row keeps the choices only, with when,
 * who and what replaced them: no key, no prompt, no answer. Free of I/O.
 */
import { TASK_NAMES } from './tasks.js';
import { normalizeSelection } from './selection.js';
import { entryInForce, isPlainObject, priorityOf, same } from './preset-orders.js';

/** The most earlier documents kept for undo. */
export const MAX_HISTORY = 20;

/** What made a change, on its history row. Fixed words; the label beside it is the owner's own. */
export const CHANGE_KINDS = Object.freeze(['edit', 'group', 'preset', 'undo']);
const CHANGE_LABEL_MAX = 80;

/** A label as it is kept: one line, trimmed and short. */
const cleanLabel = (value) =>
  (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '').slice(0, CHANGE_LABEL_MAX);

/** What made a change, cleaned for its history row: a fixed kind and a short label. */
export function cleanChange(raw) {
  const base = isPlainObject(raw) ? raw : {};
  const kind = CHANGE_KINDS.includes(base.kind) ? base.kind : 'edit';
  return { kind, label: cleanLabel(base.label) };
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
