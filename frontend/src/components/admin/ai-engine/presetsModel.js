/**
 * Presets and undo: the words the page puts on the server's answers. No
 * React and no request; PresetsTab.jsx renders what these return.
 */
import { providerLabel } from './providerLabels';
import { OTHER_GROUP, TASK_GROUPS } from './taskGroups';

/**
 * What a change would take away from one task (the server's `removes`), in
 * a sentence, or '' when it takes nothing: the providers that can answer it
 * today and could not after, and the Priority list when it would stop
 * following the task's order.
 */
export function removesWords(row, providers = []) {
  if (!row.removes) return '';
  const names = (row.removes.providers || []).map((id) => providerLabel(id, providers));
  const lost = names.length ? `This task would lose a backup: ${names.join(', ')}.` : '';
  const list = row.removes.list ? 'The Priority list would no longer follow its order.' : '';
  return [lost, list].filter(Boolean).join(' ');
}

const listOf = (ids, providers) => ids.map((id) => providerLabel(id, providers)).join(' or ');

/** Why a built-in preset leaves a task alone (the server's `kept.code`), in a sentence. */
const KEPT_WORDS = {
  'one-provider': () => 'It has one provider, so there is no backup to put first.',
  locked: (kept, providers) =>
    `Locked to ${listOf(kept.only || [], providers)}, so it keeps its own order.`,
  media: () => 'Audio, image and recording tasks are not on the Priority list.',
  planned: () => 'Not connected yet.',
};

/**
 * The note beside one task of a preview: why it is left alone, which steps a
 * lock turned away, or that its lock holds it; empty when there is nothing
 * to say.
 */
export function rowNote(row, providers = []) {
  if (row.kept) return (KEPT_WORDS[row.kept.code] || (() => 'Left as it is.'))(row.kept, providers);
  if (row.turnedAway?.length) {
    const names = row.turnedAway.map((step) => providerLabel(step.provider, providers)).join(', ');
    return `A lock keeps this task off ${names}.`;
  }
  if (!row.changed && row.only?.length) return `Locked to ${listOf(row.only, providers)}.`;
  return '';
}

/** A preview's task rows under the page's group headings, in the table's order. */
export function previewGroups(rows = []) {
  const groups = [...TASK_GROUPS, OTHER_GROUP].map((group) => ({
    id: group.id,
    label: group.label,
    rows: rows.filter((row) => (row.group || OTHER_GROUP.id) === group.id),
  }));
  return groups.filter((group) => group.rows.length > 0);
}

/** What replaced an earlier version (the server's `kind` and `label`), in words. */
const CHANGE_WORDS = {
  preset: (label) => `before the preset “${label}” was applied`,
  group: (label) => `before one order was set for “${label}”`,
  undo: () => 'before an earlier version was put back',
  edit: () => 'before a change on the Tasks tab or the Priority list',
};

export function historyWords(row) {
  const words = CHANGE_WORDS[row.kind] || CHANGE_WORDS.edit;
  return words(row.label || 'a group');
}

/** A date and time as the reader's own computer writes them, or '' for none. */
export function whenWords(iso) {
  const at = Date.parse(iso ?? '');
  return Number.isFinite(at) ? new Date(at).toLocaleString() : '';
}

/** One line under the preview's heading: how much would change. */
export function changeSummary(preview) {
  const count = preview?.changed ?? 0;
  const list = preview?.priority?.changed ? ' The Priority list changes too.' : '';
  if (count === 0 && !list) return 'Nothing would change: the choices in force are already these.';
  return `${count} task${count === 1 ? '' : 's'} would change.${list}`;
}

/** The warning above a preview when the change would take a backup step away from any task, or ''. */
export function removesSummary(preview) {
  const count = preview?.removesFallback ?? 0;
  if (count === 0) return '';
  return `${count} task${count === 1 ? '' : 's'} would lose a backup step. Each is marked below.`;
}

/** True when the preview may be stored: something changes and the save would be accepted. */
export const canStore = (preview) =>
  Boolean(preview) &&
  !(preview.errors?.length > 0) &&
  (preview.changed > 0 || preview.priority?.changed === true);
