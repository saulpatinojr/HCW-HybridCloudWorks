/**
 * "Attach from Pages" on an application's checklist (#1951).
 *
 *   Requirement checklist                         [ Attach from Pages ]
 *
 * An application lists the talks, certifications and published pieces that
 * show the work, by attaching their rows from the Evidence tab. Until now a
 * record that was not on the Evidence tab yet meant leaving the application:
 * import it there, come back, tick it on the checklist. This button does it
 * in place. It opens a dialog (a window drawn over the page) that lists what
 * the other Pages hold, with the shared record picker: a search, a filter by
 * technology, and a tick box on each row.
 *
 * WHAT "ATTACH" DOES is said in attachRecords.js: each record chosen is
 * looked up on the Evidence tab, recorded there first if it is not there yet
 * (once: a record already there is never recorded again), and its row is
 * added to this application's attached evidence. The application keeps the
 * reference, not a copy. A new row is recorded under this application's
 * program, the narrowest choice; the Evidence tab can widen it.
 *
 * WHAT IT DOES NOT TOUCH. Attaching is saved at once, like a tick on the
 * checklist, and is not part of the form below it: what is typed there and
 * not yet saved stays as it is, still unsaved.
 *
 * A record already attached to this application says "already attached" and
 * cannot be chosen. If the list cannot be read, the dialog says so and
 * closes like any other; the checklist and the Evidence tab work as before.
 *
 * The button and its dialog are the shared PickDialogButton, which returns
 * focus to the button when the dialog closes.
 */
import React, { useMemo, useState } from 'react';
import { Loader2, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PickDialogButton } from '@/components/admin/shared/PickRecordButton';
import RecordPicker from '@/components/admin/shared/RecordPicker';
import RecordSourceSwitch from '@/components/admin/shared/RecordSourceSwitch';
import { RECORD_LIMIT_MAX } from '@/lib/recordSources';
import { IMPORT_IDS_MAX } from './ambassadorModel';
import { ALREADY_ATTACHED, ATTACH_SOURCES, attachedSourceIds } from './attachRecords';

/** The button's words, its name for a screen reader and the dialog's heading: three words. */
export const ATTACH_LABEL = 'Attach from Pages';

const NO_IDS = Object.freeze([]);

/** The line under the dialog's heading. */
const describe = (programName) =>
  `Talks, certifications and live pieces the portal already holds. Each one chosen is attached to this application. One that is not on the Evidence tab yet is recorded there first, once, under ${programName || 'this program'}.`;

/**
 * What the dialog shows: the source, the list with tick boxes, and the
 * button that attaches what is ticked. The ticks belong to one source, so
 * choosing another source starts them again.
 */
function AttachRecords({ application, evidence, technology, busy, onAttach, onDone }) {
  const [source, setSource] = useState(ATTACH_SOURCES[0]);
  const [chosen, setChosen] = useState(NO_IDS);
  const attached = useMemo(
    () => attachedSourceIds(application, evidence, source),
    [application, evidence, source]
  );
  // What is counted and sent: the ticked records that are not attached already.
  const toAttach = chosen.filter((id) => !attached.includes(String(id)));

  const changeSource = (next) => {
    setSource(next);
    setChosen(NO_IDS);
  };

  return (
    <div className="space-y-4">
      <RecordSourceSwitch sources={ATTACH_SOURCES} value={source} onChange={changeSource} />
      <RecordPicker
        source={source}
        multiple
        selected={chosen}
        onChange={setChosen}
        disabledIds={attached}
        disabledReason={ALREADY_ATTACHED}
        maxSelected={IMPORT_IDS_MAX}
        limit={RECORD_LIMIT_MAX}
        preferredTechnology={technology}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={toAttach.length === 0 || busy}
          onClick={async () => {
            if (await onAttach(source, toAttach)) onDone();
          }}
        >
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          Attach {toAttach.length || ''} {toAttach.length === 1 ? 'item' : 'items'}
        </Button>
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.application the application being filled in
 * @param {Array} props.evidence the Evidence tab's rows as the page holds them
 * @param {string} [props.programName] the application's program, for the dialog's one line
 * @param {string} [props.technology] a technology to start the picker's filter on, when the source names exactly that one
 * @param {boolean} [props.busy] an attach is under way
 * @param {(source: string, ids: string[]) => Promise<boolean>} props.onAttach attaches the records chosen; true when it is done
 */
export default function AttachRecordsButton({
  application,
  evidence,
  programName,
  technology,
  busy = false,
  onAttach,
}) {
  return (
    <PickDialogButton
      label={ATTACH_LABEL}
      word={ATTACH_LABEL}
      icon={Paperclip}
      description={describe(programName)}
    >
      {(close) => (
        <AttachRecords
          application={application}
          evidence={evidence}
          technology={technology}
          busy={busy}
          onAttach={onAttach}
          onDone={close}
        />
      )}
    </PickDialogButton>
  );
}
