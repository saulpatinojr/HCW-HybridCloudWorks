/**
 * Choosing several records in a dialog, then acting on them (#1951): the
 * parts the evidence import (ImportDialog.jsx) and "Attach from Pages"
 * (AttachRecordsButton.jsx) have in common, written once.
 *
 *   useRecordChoice   the ticks, and which of them are still to be sent
 *   RecordChoiceList  the shared record picker with tick boxes, asking for
 *                     as many rows as one request gives and stopping the
 *                     ticks at the most one send takes
 *   RecordChoiceActions  Cancel, and the button that sends what is ticked:
 *                     "Import 3 items", "Attach 1 item"
 *
 * Both dialogs send their records through the evidence import, which takes
 * IMPORT_IDS_MAX at a time; that is why the limit lives here.
 */
import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import RecordPicker from '@/components/admin/shared/RecordPicker';
import { RECORD_LIMIT_MAX } from '@/lib/recordSources';
import { IMPORT_IDS_MAX } from './ambassadorModel';

const NO_IDS = Object.freeze([]);

/**
 * The ids ticked, and the ones of them to send. An id that has become
 * "taken" since it was ticked (the list behind the dialog was read again,
 * and the record is now imported or attached) is neither counted nor sent.
 *
 * @param {string[]} takenIds the ids that cannot be chosen
 * @returns {{ chosen: string[], setChosen: Function, pending: string[], clear: () => void }}
 */
export function useRecordChoice(takenIds = NO_IDS) {
  const [chosen, setChosen] = useState(NO_IDS);
  const pending = useMemo(() => {
    const taken = new Set(takenIds.map(String));
    return chosen.filter((id) => !taken.has(String(id)));
  }, [chosen, takenIds]);
  return { chosen, setChosen, pending, clear: () => setChosen(NO_IDS) };
}

/**
 * @param {object} props
 * @param {string} props.source the record source to list
 * @param {{ chosen: string[], setChosen: Function }} props.choice from useRecordChoice
 * @param {string[]} props.takenIds rows shown ticked and switched off
 * @param {string} props.takenReason the words that mark them
 * @param {string|string[]} [props.preferredTechnology] a technology to start the filter on, or several in order of preference (RecordPicker's `preferredTechnology`)
 * @param {number} [props.maxSelected] fewer ticks than one send takes, when the dialog has a tighter limit of its own
 * @param {(row: object) => string} [props.blockedReason] the dialog's own rule for a row that cannot be chosen (RecordPicker's `blockedReason`)
 */
export function RecordChoiceList({
  source,
  choice,
  takenIds,
  takenReason,
  preferredTechnology,
  maxSelected = IMPORT_IDS_MAX,
  blockedReason,
}) {
  return (
    <RecordPicker
      source={source}
      multiple
      selected={choice.chosen}
      onChange={choice.setChosen}
      disabledIds={takenIds}
      disabledReason={takenReason}
      blockedReason={blockedReason}
      maxSelected={maxSelected}
      limit={RECORD_LIMIT_MAX}
      preferredTechnology={preferredTechnology}
    />
  );
}

/**
 * The two buttons, in the order every dialog here has them. They are drawn
 * as they are, with nothing around them, so each dialog lays them out its
 * own way.
 *
 * @param {object} props
 * @param {string} props.verb the first word of the button that sends: "Import", "Attach"
 * @param {number} props.count how many records it will send; none switches it off
 * @param {boolean} [props.busy] a send is under way: both buttons are switched off
 * @param {() => void} props.onCancel
 * @param {() => void} props.onConfirm
 */
export function RecordChoiceActions({ verb, count, busy = false, onCancel, onConfirm }) {
  return (
    <>
      <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="button" disabled={count === 0 || busy} onClick={onConfirm}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
        {verb} {count || ''} {count === 1 ? 'item' : 'items'}
      </Button>
    </>
  );
}
