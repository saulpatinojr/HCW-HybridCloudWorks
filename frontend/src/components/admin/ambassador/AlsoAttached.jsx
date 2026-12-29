/**
 * "Also attached", under an application's requirement checklist (#1951).
 *
 * The checklist lists a piece of evidence under each requirement that takes
 * it, with a tick that attaches or detaches it. A row can be attached to the
 * application and be listed under no requirement: it is filed under another
 * program, or no requirement here lists it, or its row has since been
 * removed from the Evidence tab (attachRecords.js notOnChecklist finds them
 * and says which). Without this list such a row would be attached and
 * nowhere on the page, with no tick to take it off again.
 *
 * Each row here is ticked, says in a few words why it is not listed above,
 * and can be unticked, which detaches it exactly as a tick above does. The
 * list is not drawn when there is nothing in it.
 *
 * A row filed under another program moves up to the checklist once this
 * program is added to it on the Evidence tab. That is the owner's to choose:
 * nothing here changes which programs a row is filed under.
 */
import React from 'react';
import { sourceLabel } from './ambassadorModel';

/** The heading: three words at most. */
export const ALSO_ATTACHED = 'Also attached';

/** What a row whose evidence is no longer on the Evidence tab is called. */
const REMOVED_TITLE = 'A removed item';

/** The words after a row's title: its date and source when it still has them, then the reason. */
function details(item, reason) {
  if (!item) return reason;
  return `${item.date || 'undated'} · ${sourceLabel(item.sourceModule)} · ${reason}`;
}

/**
 * @param {object} props
 * @param {Array<{ id: string, item: object|null, reason: string }>} props.rows from notOnChecklist
 * @param {(evidenceId: string) => void} props.onToggle the checklist's own toggle: it detaches a ticked row
 * @param {boolean} [props.busy] the application is being saved
 */
export default function AlsoAttached({ rows, onToggle, busy = false }) {
  if (rows.length === 0) return null;
  return (
    <div
      className="rounded-md border border-border p-3"
      role="group"
      aria-labelledby="workspace-also-attached"
      aria-describedby="workspace-also-attached-hint"
    >
      <h4 id="workspace-also-attached" className="text-base font-semibold">
        {ALSO_ATTACHED}
      </h4>
      {/* The group names this line, so it is read on the way into the tick boxes. */}
      <p id="workspace-also-attached-hint" className="mt-1 text-sm text-muted-foreground">
        Attached to this application, but not listed under a requirement above. Untick one to detach
        it.
      </p>
      <ul className="mt-2 space-y-1">
        {rows.map(({ id, item, reason }) => (
          <li key={id} className="flex items-center gap-2 text-sm">
            <input
              id={`also-attached-${id}`}
              type="checkbox"
              checked
              disabled={busy}
              onChange={() => onToggle(id)}
            />
            <label htmlFor={`also-attached-${id}`} className="min-w-0 break-words">
              {item?.title || REMOVED_TITLE}{' '}
              <span className="text-sm text-muted-foreground">· {details(item, reason)}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
