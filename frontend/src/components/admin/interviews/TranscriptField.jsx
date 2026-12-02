/**
 * The Transcript box of the interview form's "Paste a transcript" choice,
 * with the button that fills it from a stored recording (#1984).
 *
 *   Transcript                              [ Pick a recording ]
 *   [                                                          ]
 *   Filled from the recording: transcript, title.
 *   Lines that start with a speaker's name and a colon …
 *
 * The box is an ordinary box: a transcript is pasted or typed into it as
 * before. The button opens the shared picker on the Recording Hub's stored
 * recordings that have a transcript (components/admin/shared/
 * PickRecordButton.jsx). Pressing one reads that recording and fills the box
 * with its transcript, unless the owner has pasted or typed one, which is
 * never replaced (recordingPick.js has the rules).
 *
 * The line under the box says what is happening and what happened: that the
 * recording is being read, what the pick filled and what it left, that the
 * transcript is too long for an interview, or that the recording could not
 * be read. It is a status region that is always on the page, and both the
 * button and the box are described by it, so a screen reader reads it when
 * focus comes back from the picker (PickNote says why both are needed).
 *
 * While the recording is being read the button cannot open the picker again
 * (`busy`), and it keeps the focus. The box stays usable all the time: if
 * the list or the recording cannot be read, the transcript is pasted by hand.
 *
 * The button shows its whole name, not the one word "Pick", because it sits
 * on the label's line and not beside a one-line box.
 *
 * @param {object} props
 * @param {string} props.id the form's id, which this field builds its own ids from
 * @param {string} [props.value] what the Transcript box holds
 * @param {(patch: object) => void} props.onChange
 * @param {{ reading: boolean, words: string, start: (row: object) => void }} props.pick
 *   the form's pick state (useRecordingPick.js): whether the picked recording
 *   is being read, the line to show, and what to call with a picked row
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import PickNote from '@/components/admin/shared/PickNote';
import PickRecordButton from '@/components/admin/shared/PickRecordButton';
import { LIMITS } from './interviewLimits';

const PICK_LABEL = 'Pick a recording';

const PICK_DESCRIPTION =
  'Press one to fill the Transcript box from it. A transcript you have pasted or typed is kept.';

export default function TranscriptField({ id, value, onChange, pick }) {
  const boxId = `${id}-transcript`;
  const noteId = `${id}-transcript-pick`;
  const hintId = `${id}-transcript-hint`;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label htmlFor={boxId} className="text-sm font-medium">
          Transcript
        </label>
        {/* No `needsLink`: a stored recording has no link, and the form takes its transcript. */}
        <PickRecordButton
          source="recordings"
          label={PICK_LABEL}
          word={PICK_LABEL}
          description={PICK_DESCRIPTION}
          describedBy={noteId}
          busy={pick.reading}
          onPick={pick.start}
        />
      </div>
      <Textarea
        id={boxId}
        className="mt-1"
        rows={10}
        value={value || ''}
        maxLength={LIMITS.MAX_TRANSCRIPT}
        aria-describedby={`${noteId} ${hintId}`}
        onChange={(event) => onChange({ transcript: event.target.value })}
      />
      {/* `mb-0` takes back the gap the site puts under every paragraph, and
          while the line is empty it has no gap above it either, so the box
          and its hint sit as they did before the line existed. */}
      <PickNote id={noteId} className="mb-0 mt-1 empty:mt-0">
        {pick.reading && (
          <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden="true" />
        )}
        {pick.words}
      </PickNote>
      <p id={hintId} className="mt-1 text-xs text-muted-foreground">
        Lines that start with a speaker&apos;s name and a colon (for example &quot;Speaker 1:
        &quot;) are kept as that speaker.
      </p>
    </div>
  );
}
