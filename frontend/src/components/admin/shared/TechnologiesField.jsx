/**
 * TechnologiesField: the tick boxes that say which technologies a record is
 * about (#1985).
 *
 *   Technologies
 *   [x] Azure  [ ] AWS  [ ] GCP  [x] Terraform  …
 *
 * One tick box for each entry of the portal's provider list
 * (lib/technologies.js TECHNOLOGY_OPTIONS), any number of them or none. A
 * talk's form and a program's settings both draw this one component, so the
 * two always offer the same list. `value` is the list of names chosen, as
 * they are stored ('Aws'); each box shows the name's label ('AWS').
 *
 * WHERE THE EXPLANATION GOES is the form's choice, by the rule in
 * docs/standards/admin-design-system.md ("Where the explanations are"): a
 * one-line hint stays under the field (`hint`), a longer explanation goes in
 * a question-mark card beside the label (`about`, an InfoCard).
 *
 * The group is named by its label alone (`aria-labelledby`), so a screen
 * reader says "Technologies" and not the card button's name as well. A hint
 * is read after the name, as the group's description.
 */
import React, { useId } from 'react';
import { TECHNOLOGY_OPTIONS, toggleTechnology } from '@/lib/technologies';

/**
 * @param {object} props
 * @param {string[]} [props.value] the names chosen, as stored; anything that is not a list counts as none
 * @param {(names: string[]) => void} props.onChange called with the new list when a box is ticked or unticked
 * @param {string} [props.hint] one plain line under the boxes
 * @param {React.ReactNode} [props.about] a question-mark card to draw beside the label, for a longer explanation
 * @param {string} [props.className] the group's own classes (its spacing, and how many columns of the form it spans)
 * @param {string} [props.labelClassName] the label's classes, so it looks like the other labels of the form it is in
 */
export default function TechnologiesField({
  value,
  onChange,
  hint,
  about,
  className = 'space-y-1',
  labelClassName = 'text-sm font-medium text-muted-foreground',
}) {
  const id = useId();
  const chosen = Array.isArray(value) ? value : [];
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      className={className}
    >
      <div className="flex items-center gap-1">
        <span id={`${id}-label`} className={labelClassName}>
          Technologies
        </span>
        {about}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {TECHNOLOGY_OPTIONS.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-base">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={chosen.includes(option.value)}
              onChange={(e) => onChange(toggleTechnology(chosen, option.value, e.target.checked))}
            />
            {option.label}
          </label>
        ))}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mb-0 text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
