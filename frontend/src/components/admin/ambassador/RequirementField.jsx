/**
 * "Counts toward" on the evidence form: the requirement a hand-entered row
 * is filed under (evidenceRequirement.js has the rules). Drawn only for a
 * hand-entered row; an imported row, or one given another source, has none.
 */
import React from 'react';
import { Field, SelectField } from './Parts';
import { isHandEntered } from './evidenceRequirement';

const NONE_TO_PICK =
  'No requirement of these programs takes hand-entered evidence, so this row will not count toward one. Tick another program, or choose the source that describes it.';

export default function RequirementField({ form, imported, choices, error, onChange }) {
  if (!isHandEntered(form, imported)) return null;
  if (choices.length === 0) {
    return (
      <Field id="evidence-requirement" label="Counts toward" className="md:col-span-2">
        <p id="evidence-requirement" className="text-xs text-muted-foreground">
          {NONE_TO_PICK}
        </p>
      </Field>
    );
  }
  return (
    <SelectField
      id="evidence-requirement"
      label="Counts toward *"
      className="md:col-span-2"
      value={form.requirementId}
      onChange={onChange}
      options={[{ value: '', label: 'Pick a requirement' }, ...choices]}
      error={error}
      hint="A hand-entered row counts toward the one requirement picked here, in each program named beside it."
    />
  );
}
