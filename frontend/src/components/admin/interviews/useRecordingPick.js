/**
 * useRecordingPick: what the interview form holds for its "Pick a recording"
 * button (#1984): whether the picked recording is being read, the note of
 * what the last pick wrote, and the line to show under the Transcript box.
 *
 * A pick is two steps. The shared picker hands over a row (a title and a
 * day); this hook then reads that one recording, with its transcript, from
 * the Recording Hub's own route (`loadRecording`, GET cms/recordings/{id}),
 * and fills the form by the rules in recordingPick.js. The reading itself,
 * with "only the latest pick counts", is the shared `usePickedRead`.
 *
 * The transcript goes from the answer straight into the form (`onChange`)
 * and into the note of what the pick wrote. It is kept nowhere else.
 *
 * @param {object} options
 * @param {object} options.form the form's values, `transcript` and (on the new-interview page) `title`
 * @param {(patch: object) => void} options.onChange the form's own way of changing its values
 * @param {boolean} [options.fillsTitle] the form has a Title box a pick may fill
 * @returns {{ reading: boolean, words: string, start: (row: object) => Promise<void> }}
 *   `words` is the line under the Transcript box: that the recording is being
 *   read, why the read failed, or what the last pick filled; '' before any.
 */
import { useState } from 'react';
import { usePickedRead } from '@/components/admin/shared/usePickedRead';
import { loadRecording } from '@/lib/recordSources';
import {
  NOTHING_PICKED,
  READING_WORDS,
  formAfterPickedRecording,
  recordingReadProblem,
  wroteStillHeld,
} from './recordingPick';

const readPicked = (row) => loadRecording(row.id);

export function useRecordingPick({ form, onChange, fillsTitle = false }) {
  const [picked, setPicked] = useState({ wrote: NOTHING_PICKED, note: '' });
  // Typing in a box a pick filled makes it the owner's: the note of what the
  // pick wrote there is dropped as soon as the box holds anything else.
  const wrote = wroteStillHeld(picked.wrote, form);
  if (wrote !== picked.wrote) setPicked((was) => ({ ...was, wrote }));

  const read = usePickedRead({
    read: readPicked,
    problemWords: recordingReadProblem,
    // Run with the form as it is when the answer arrives, so a transcript
    // pasted while the read was out is kept.
    onAnswer: (recording) => {
      const next = formAfterPickedRecording(form, wrote, recording, { withTitle: fillsTitle });
      onChange(next.patch);
      setPicked({ wrote: next.wrote, note: next.note });
    },
  });

  return {
    reading: read.reading,
    start: read.start,
    words: read.reading ? READING_WORDS : read.problem || picked.note,
  };
}
