/**
 * The requirement a hand-entered evidence row counts toward.
 *
 * A row can name one requirement (`requirementId`); it then counts toward
 * that requirement only. A row entered by hand says nothing else about what
 * kind of work it was, so in a program that counts items it counts toward no
 * requirement until it is filed under one, and the form asks for the
 * requirement before it saves. An imported row (a talk, a certification, a
 * published piece) already says what it is by its source, so it is left as
 * it was.
 *
 * A PROGRAM SCORED IN CREDITS IS DIFFERENT. Each of its requirements is a
 * threshold on one running total of credits, so a row counts toward all of
 * them whether or not it is filed, and filing it under one requirement would
 * take its credits away from the others. So such a program's requirements
 * are never offered here, and a row whose credits a credits-scored program
 * would count is never made to pick (`requirementState` says which case a
 * form is in).
 *
 * No React and no fetching; evidenceRequirement.test.js pins the rules.
 */
import { evidenceRelevant, readinessUnit } from './ambassadorModel';

/** A row the owner typed in: its source is "manual" and no import made it. */
export const isHandEntered = (form, imported) => !imported && form?.sourceModule === 'manual';

/**
 * The programs the row counts for: the ones it is ticked for (and a program
 * additional to one of those), or, for a row that ticks none and so counts
 * for every program, every program switched on.
 */
function programsFor(programs, programIds) {
  const ids = Array.isArray(programIds) ? programIds : [];
  return (programs || []).filter(
    (program) =>
      evidenceRelevant({ programIds: ids }, program.id, program.parentProgramId) &&
      (ids.length > 0 || program.enabled !== false)
  );
}

const scoredInCredits = (program) => readinessUnit(program) === 'credits';

/** Whether a requirement takes evidence stored under the `manual` source (one listing no types takes any). */
function takesManual(requirement) {
  const types = Array.isArray(requirement?.evidenceTypes) ? requirement.evidenceTypes : [];
  return types.length === 0 || types.includes('manual');
}

/**
 * The pull-down's choices: each requirement that takes hand-entered
 * evidence, of the programs the row counts for that count items, as
 * `{ value, label }`. A requirement id two programs share is one choice that
 * names both, because the row then counts toward it in both. A program
 * scored in credits offers none (see the header).
 */
export function requirementChoices(programs, programIds) {
  const byId = new Map();
  for (const program of programsFor(programs, programIds).filter((p) => !scoredInCredits(p))) {
    for (const requirement of (program.requirements || []).filter(takesManual)) {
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

const creditsOf = (form) => Math.max(0, Number(form?.metrics?.credits) || 0);

/** The case with nothing to draw: an imported row, or one given another source. */
const NOT_ASKED = Object.freeze({ kind: 'none', choices: [], creditsPrograms: [] });

/**
 * Which case the form is in, as `{ kind, choices, creditsPrograms }`:
 *
 *   none          not a hand-entered row: nothing is drawn or asked
 *   credits-only  every program it counts for is scored in credits: it
 *                 counts toward each threshold as it is, nothing to pick
 *   nothing       no requirement of its programs takes hand-entered
 *                 evidence: nothing to pick, and the form says so
 *   optional      it carries credits that a credits-scored program counts
 *                 (`creditsPrograms`, by name), and another program counts
 *                 items: a pick is offered with a warning, never required,
 *                 because filing it would take its credits out of the
 *                 credits-scored program's other thresholds
 *   required      otherwise: one of `choices` must be picked
 */
export function requirementState(form, programs, imported) {
  if (!isHandEntered(form, imported)) return NOT_ASKED;
  const counted = programsFor(programs, form.programIds);
  const inCredits = counted.filter(scoredInCredits);
  const choices = requirementChoices(programs, form.programIds);
  const creditsPrograms = creditsOf(form) > 0 ? inCredits.map((program) => program.name) : [];
  return {
    kind: stateKind(counted, inCredits, choices, creditsPrograms),
    choices,
    creditsPrograms,
  };
}

function stateKind(counted, inCredits, choices, creditsPrograms) {
  if (counted.length > 0 && inCredits.length === counted.length) return 'credits-only';
  if (choices.length === 0) return 'nothing';
  return creditsPrograms.length > 0 ? 'optional' : 'required';
}

export const REQUIREMENT_REQUIRED =
  'Pick the requirement this counts toward. A hand-entered row that names none counts toward no requirement.';

/** The sentence under the pull-down when a pick is still needed, or ''. */
export function requirementError(form, state) {
  if (state?.kind !== 'required') return '';
  return state.choices.some((choice) => choice.value === form.requirementId)
    ? ''
    : REQUIREMENT_REQUIRED;
}

/**
 * `{ requirementId }` when the owner changed it on a hand-entered row, `{}`
 * otherwise, so a save that did not touch it sends exactly what it sent
 * before the field was on the form. Clearing a pick sends `null`.
 */
export function requirementChange(form, openedRequirementId, imported) {
  if (!isHandEntered(form, imported)) return {};
  const picked = form.requirementId || '';
  return picked === (openedRequirementId || '') ? {} : { requirementId: picked || null };
}
