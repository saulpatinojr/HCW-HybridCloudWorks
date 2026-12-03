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
 * WHILE THE ATTACH IS OUT the dialog cannot be closed (not by Escape, the
 * close button or a press outside) and both of its buttons are switched off,
 * so a second press sends nothing and the answer always has a dialog to come
 * back to. If the attach did not finish, the dialog stays open with its
 * ticks and a message says what to do (useAttachRecords.js).
 *
 * HOW MANY. An application keeps 500 rows attached at most (attachRecords.js
 * ATTACHED_MAX). The ticks stop at the room that is left, and a line above
 * the list says so when that, and not the most one import takes, is the
 * limit. With no room left no record can be chosen, and the line says why.
 *
 * A record already attached to this application says "already attached" and
 * cannot be chosen. If the list cannot be read, the dialog says so and
 * closes like any other; the checklist and the Evidence tab work as before.
 *
 * The button and its dialog are the shared PickDialogButton, which returns
 * focus to the button when the dialog closes. The list and the two buttons
 * under it are RecordChoice.jsx, which the evidence import uses too.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { PickDialogButton } from '@/components/admin/shared/PickRecordButton';
import RecordSourceSwitch from '@/components/admin/shared/RecordSourceSwitch';
import {
  ALREADY_ATTACHED,
  ATTACH_SOURCES,
  attachRoom,
  attachedSourceIds,
  roomNote,
  roomRule,
} from './attachRecords';
import { RecordChoiceActions, RecordChoiceList, useRecordChoice } from './RecordChoice';

/** The button's words, its name for a screen reader and the dialog's heading: three words. */
export const ATTACH_LABEL = 'Attach from Pages';

/** The line under the dialog's heading. What the list holds is said by "From", just below it. */
const describe = (programName) =>
  `Each one chosen is attached to this application. One that is not on the Evidence tab yet is recorded there first, once, under ${programName || 'this program'}.`;

/**
 * One attach at a time. `sending` is true while one is out; a press that
 * arrives then is answered false at once and sends nothing. The ref is what
 * stops the second of two fast presses: the page has not been drawn again
 * between them, so the button is not switched off yet.
 */
function useOneAtATime(run) {
  const out = useRef(false);
  const [sending, setSending] = useState(false);
  const send = async (...args) => {
    if (out.current) return false;
    out.current = true;
    setSending(true);
    try {
      return await run(...args);
    } finally {
      out.current = false;
      setSending(false);
    }
  };
  return [sending, send];
}

/**
 * What the dialog shows: the source, the list with tick boxes, and the
 * button that attaches what is ticked. The ticks belong to one source, so
 * choosing another source starts them again.
 */
function AttachRecords({ application, evidence, technology, busy, onAttach, onDone }) {
  const [source, setSource] = useState(ATTACH_SOURCES[0]);
  const attached = useMemo(
    () => attachedSourceIds(application, evidence, source),
    [application, evidence, source]
  );
  // What is counted and sent: the ticked records that are not attached already.
  const choice = useRecordChoice(attached);

  const room = attachRoom(application);
  const note = roomNote(room);

  const changeSource = (next) => {
    setSource(next);
    choice.clear();
  };

  return (
    <div className="space-y-4">
      <RecordSourceSwitch sources={ATTACH_SOURCES} value={source} onChange={changeSource} />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <RecordChoiceList
        source={source}
        choice={choice}
        takenIds={attached}
        takenReason={ALREADY_ATTACHED}
        preferredTechnology={technology}
        {...roomRule(room)}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <RecordChoiceActions
          verb="Attach"
          count={choice.pending.length}
          busy={busy}
          onCancel={onDone}
          onConfirm={async () => {
            if (await onAttach(source, choice.pending)) onDone();
          }}
        />
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.application the application being filled in
 * @param {Array} props.evidence the Evidence tab's rows as the page holds them
 * @param {string} [props.programName] the application's program, for the dialog's one line
 * @param {string[]} [props.technology] the technologies to start the picker's filter on, in order of preference: the first one the chosen source names is used, and it is worked out again when another source is chosen
 * @param {boolean} [props.busy] the application or an import is being saved by something else: nothing can be attached until it is done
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
  const [sending, attach] = useOneAtATime(onAttach);
  return (
    <PickDialogButton
      label={ATTACH_LABEL}
      word={ATTACH_LABEL}
      icon={Paperclip}
      description={describe(programName)}
      locked={sending}
    >
      {(close) => (
        <AttachRecords
          application={application}
          evidence={evidence}
          technology={technology}
          busy={busy || sending}
          onAttach={attach}
          onDone={close}
        />
      )}
    </PickDialogButton>
  );
}
