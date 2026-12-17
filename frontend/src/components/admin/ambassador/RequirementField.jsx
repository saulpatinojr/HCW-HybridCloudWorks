/**
 * "Counts toward" on the evidence form: the requirement a hand-entered row
 * is filed under. evidenceRequirement.js has the rules and says which case
 * the form is in (`state.kind`); this file only draws that case. An imported
 * row, or one given another source, draws nothing.
 */
import React from 'react';
import { Field, SelectField } from './Parts';

const NOTES = {
  'credits-only':
    'Nothing to pick: every program this counts for is scored in credits, and its credits count toward each of that program’s thresholds as they are.',
  nothing:
    'No requirement of these programs takes hand-entered evidence, so this row will not count toward one. Tick another program, or choose the source that describes it.',
};

const HINT =
  'A hand-entered row counts toward the one requirement picked here, in each program named beside it.';

/** What filing would cost a credits-scored program, and the way to count in both. */
function creditsWarning(names) {
  return `Not required for this row: it carries credits, and ${names.join(', ')} (scored in credits) counts them toward every one of its thresholds only while the row names no requirement. Without a pick it counts toward no requirement of the other programs. To count in both, add it as two rows, one for each program.`;
}

export default function RequirementField({ form, state, error, onChange }) {
  if (state.kind === 'none') return null;
  if (NOTES[state.kind]) {
    return (
      <Field id="evidence-requirement" label="Counts toward" className="md:col-span-2">
        <p id="evidence-requirement" className="text-xs text-muted-foreground">
          {NOTES[state.kind]}
        </p>
      </Field>
    );
  }
  const optional = state.kind === 'optional';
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
      error={error}
      hint={optional ? creditsWarning(state.creditsPrograms) : HINT}
    />
  );
}
