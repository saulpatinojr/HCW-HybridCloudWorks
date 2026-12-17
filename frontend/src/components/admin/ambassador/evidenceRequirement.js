/**
 * The requirement a hand-entered evidence row counts toward.
 *
 * A row can name one requirement (`requirementId`); it then counts toward
 * that requirement only. A row entered by hand says nothing else about what
 * kind of work it was, so the form asks for the requirement before it saves,
 * and a hand-entered row that names none is listed on the readiness panel as
 * not counting yet. An imported row (a talk, a certification, a published
 * piece) already says what it is by its source, so it is left as it was.
 *
 * No React and no fetching; evidenceRequirement.test.js pins the rules.
 */
import { evidenceCountsToward, evidenceRelevant } from './ambassadorModel';

/** A row the owner typed in: its source is "manual" and no import made it. */
export const isHandEntered = (form, imported) => !imported && form?.sourceModule === 'manual';

/**
 * The programs whose requirements the row can count toward: the ones it is
 * ticked for (and a program additional to one of those), or, for a row that
 * ticks none and so counts for every program, every program switched on.
 */
function programsFor(programs, programIds) {
  const ids = Array.isArray(programIds) ? programIds : [];
  return (programs || []).filter(
    (program) =>
      evidenceRelevant({ programIds: ids }, program.id, program.parentProgramId) &&
      (ids.length > 0 || program.enabled !== false)
  );
}

/**
 * The pull-down's choices: each requirement, of the programs the row counts
 * for, that takes hand-entered evidence, as `{ value, label }`. A
 * requirement id two programs share is one choice that names both, because
 * the row then counts toward it in both.
 */
export function requirementChoices(programs, programIds) {
  const byId = new Map();
  for (const program of programsFor(programs, programIds)) {
    for (const requirement of program.requirements || []) {
      if (!evidenceCountsToward({ sourceModule: 'manual' }, requirement)) continue;
      const entry = byId.get(requirement.id) || { label: requirement.label, names: [] };
      entry.names.push(program.name);
      byId.set(requirement.id, entry);
    }
  }
  return [...byId].map(([value, entry]) => ({
    value,
    label: `${entry.label || value} (${entry.names.join(', ')})`,
  }));
}

export const REQUIREMENT_REQUIRED =
  'Pick the requirement this counts toward. A hand-entered row that names none counts toward no requirement.';

/** The sentence under the pull-down when a pick is still needed, or ''. */
export function requirementError(form, choices, imported) {
  if (!isHandEntered(form, imported) || choices.length === 0) return '';
  return choices.some((choice) => choice.value === form.requirementId) ? '' : REQUIREMENT_REQUIRED;
}

/**
 * `{ requirementId }` when the owner changed it on a hand-entered row, `{}`
 * otherwise, so a save that did not touch it sends exactly what it sent
 * before the field was on the form.
 */
export function requirementChange(form, openedRequirementId, imported) {
  if (!isHandEntered(form, imported)) return {};
  const picked = form.requirementId || '';
  return picked === (openedRequirementId || '') ? {} : { requirementId: picked || null };
}
