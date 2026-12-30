/**
 * A labelled pull-down whose first option stands for "nothing chosen". Used
 * for a framework's provider and for how it is organised, on the board and
 * in the New framework box, so the two always offer the same choices.
 */
import React from 'react';

/**
 * @param {{
 *   id: string, label: string, value: string,
 *   onChange: (value: string) => void,
 *   options: ReadonlyArray<{ value: string, label: string }>,
 *   emptyLabel: string, required?: boolean, describedBy?: string,
 * }} props
 */
export default function FrameworkChoice({
  id,
  label,
  value,
  onChange,
  options,
  emptyLabel,
  required = false,
  describedBy,
}) {
  return (
    <div>
      <label htmlFor={id} className="font-semibold text-muted-foreground text-base">
        {label}
      </label>
      <select
        id={id}
        value={value}
        required={required}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        className="site-field mt-1"
      >
        <option value="">{emptyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
