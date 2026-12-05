/**
 * TechnologyChips: the technologies a record names, as small grey chips
 * under its name in a table or a list (#1967).
 *
 *   Example Talk
 *   (Azure) (AWS) (Terraform)
 *
 * Each chip shows the word its tick box shows in the form
 * (TechnologiesField, through lib/technologies.js chosenTechnologyOptions),
 * so a stored 'Aws' reads 'AWS' here as it does there. The chips wrap onto
 * a second line rather than widen the table. A technology is a kind, not a
 * state, so the chips are grey (docs/standards/admin-design-system.md,
 * "Decoration is grey"). A record that names none draws nothing at all.
 *
 * The chips are a list named "Technologies", so a screen reader says what
 * the words are and how many there are.
 */
import React from 'react';
import { Badge } from '@/components/ui/badge';
import { chosenTechnologyOptions } from '@/lib/technologies';

/**
 * @param {object} props
 * @param {string[]} [props.values] the names as stored; anything that is not a list counts as none
 * @param {string} [props.className] the list's own spacing (for example its gap from the name above)
 */
export default function TechnologyChips({ values, className = 'mt-1' }) {
  const options = chosenTechnologyOptions(values);
  if (options.length === 0) return null;
  return (
    <ul aria-label="Technologies" className={`flex flex-wrap gap-1 ${className}`}>
      {options.map((option) => (
        <li key={option.value}>
          <Badge
            variant="outline"
            className="px-1.5 py-0 text-xs font-normal text-muted-foreground"
          >
            {option.label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
