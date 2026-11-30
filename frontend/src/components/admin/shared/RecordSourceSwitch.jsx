/**
 * RecordSourceSwitch: which Page's records a picker is showing (#1951).
 *
 *   From [ Talks v ]
 *
 * Some fields can be filled from more than one kind of record: a link in an
 * application may be a talk's, a certification's or a published piece's. A
 * form with such a field gives its picker the sources that fit, and this
 * pull-down chooses among them. One control, not a button for each source,
 * so the form does not grow a button every time a source is added.
 *
 * `sources` are record source ids (lib/recordSources.js RECORD_SOURCES); an
 * id that is not on that list is left out. Each is shown by the source's own
 * label ("Talks", "Certifications", "Live pieces"). With fewer than two
 * sources there is nothing to choose, and nothing is drawn.
 *
 * The record picker starts again from an empty search when its source
 * changes (RecordPicker.jsx), so changing this never leaves an old search
 * or an old list on screen.
 */
import React, { useId } from 'react';
import { Label } from '@/components/ui/label';
import { recordSourceById } from '@/lib/recordSources';

// The same box as the record picker's Technology pull-down, so the two line up.
const SELECT =
  'block h-8 min-w-0 w-full rounded-md border border-border bg-background px-2 text-xs sm:w-48';

/** The sources given that are on the list, as the list's own entries. */
export function knownSources(sources) {
  return (Array.isArray(sources) ? sources : []).map(recordSourceById).filter(Boolean);
}

/**
 * @param {object} props
 * @param {string[]} props.sources the record source ids to choose among
 * @param {string} props.value the id chosen now
 * @param {(id: string) => void} props.onChange called with the id chosen
 * @param {string} [props.label] the pull-down's label, "From" when not given
 */
export default function RecordSourceSwitch({ sources, value, onChange, label = 'From' }) {
  const id = useId();
  const options = knownSources(sources);
  if (options.length < 2) return null;
  return (
    <div className="min-w-0">
      <Label className="text-xs" htmlFor={id}>
        {label}
      </Label>
      <select
        id={id}
        className={SELECT}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((source) => (
          <option key={source.id} value={source.id}>
            {source.label}
          </option>
        ))}
      </select>
    </div>
  );
}
