/**
 * "Counts toward" on the evidence form: the requirement a hand-entered row
 * is filed under. evidenceRequirement.js has the rules and says which case
 * the form is in (`state.kind`); this file only draws that case. An imported
 * row, or one given another source, draws nothing.
 */
import React from 'react';
import { SelectField } from './Parts';
import { hasPickNotOffered } from './evidenceRequirement';

const NOTES = {
  'credits-only':
    'Nothing to pick: every program this counts for is scored in credits, and its credits count toward each of that program’s thresholds as they are.',
  nothing:
    'No requirement of these programs takes hand-entered evidence, so this row will not count toward one. Tick another program, or choose the source that describes it.',
};

const HINT =
  'A hand-entered row counts toward the one requirement picked here, in each program named beside it.';

/** The mixed case: what a pick does, and what leaving it empty does. */
function creditsWarning(names) {
  return `Not required for this row, because it carries credits. With a pick, ${names.join(', ')} (scored in credits) counts its credits toward that one requirement only and no longer toward its other thresholds. Without a pick, they count toward every threshold there, and the row counts toward no requirement of the other programs.`;
}

const NOT_OFFERED =
  'This row is filed under a requirement that is not one of the choices here. It stays filed there unless you pick one.';

/** The two cases with nothing to pick: a titled note, with no label pointing at a control. */
function Note({ children }) {
  return (
    <div
      role="group"
      aria-labelledby="evidence-requirement-title"
      className="min-w-0 md:col-span-2"
      data-testid="evidence-requirement-note"
    >
      <p id="evidence-requirement-title" className="mb-0 text-xs font-medium">
        Counts toward
      </p>
      <p className="mb-0 mt-1 text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export default function RequirementField({ form, state, error, onChange }) {
  if (state.kind === 'none') return null;
  if (NOTES[state.kind]) return <Note>{NOTES[state.kind]}</Note>;
  const optional = state.kind === 'optional';
  const hint = optional ? creditsWarning(state.creditsPrograms) : HINT;
  return (
    <SelectField
      id="evidence-requirement"
      label={optional ? 'Counts toward' : 'Counts toward *'}
      className="md:col-span-2"
      value={form.requirementId}
      onChange={onChange}
      options={[
        { value: '', label: optional ? 'No requirement' : 'Pick a requirement' },
        ...state.choices,
      ]}
      // Shown only while a pick is required: the case can change as programs are ticked.
      error={optional ? undefined : error}
      hint={hasPickNotOffered(form, state) ? `${hint} ${NOT_OFFERED}` : hint}
    />
  );
}
