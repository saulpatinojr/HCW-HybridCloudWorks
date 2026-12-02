/**
 * The interview form's rules for a picked recording (#1984). Pure functions,
 * so TranscriptField.jsx only draws and useRecordingPick.js only holds state.
 *
 * The form's "Pick a recording" button lists the Recording Hub's stored
 * recordings that have a transcript. The form then reads the one picked, and
 * that recording can fill two boxes:
 *
 *   - Transcript: the recording's transcript, whole, as stored but for its
 *     line endings (see LINE ENDINGS below).
 *   - Title: the recording's title, on the form that has a Title box (the
 *     new-interview page) and only when it fits an interview's title. A
 *     recording with no name of its own arrives named "Recording <id>" (the
 *     server's stand-in); that is not written.
 *
 * A PICK NEVER REPLACES WHAT THE OWNER PASTED OR TYPED. It writes a box only
 * when the box is empty or still holds exactly what an earlier pick wrote
 * (lib/pickedText.js has the one rule every form follows). The line under
 * the Transcript box says what the pick filled and what it left, and when
 * the transcript was left it says how to replace it: clear the box and pick
 * again.
 *
 * A TRANSCRIPT THAT IS TOO LONG IS NOT CUT. An interview takes 400,000
 * characters at most; a stored recording's transcript has no limit. A longer
 * one is not written at all, in part or in whole: the line says how long it
 * is and what the limit is, and every box is left as it was. Cutting it
 * would publish an interview that stops mid-sentence without anyone having
 * chosen where. When a box already holds something (the owner's words, or
 * an earlier pick's), the line ends "The boxes are as they were.", so it is
 * plain that the earlier text is still there and is not this recording's.
 *
 * LINE ENDINGS ARE MADE ONE KIND BEFORE ANYTHING ELSE. A transcript stored
 * on Windows ends its lines with two characters (a carriage return and a
 * line feed); a text box keeps one (the line feed) and changes the others
 * the first time it is edited. So the transcript is changed to the box's
 * kind once, here, as it is taken into the form. What the form holds, what
 * the box shows and what is sent are then the same text, "still holds what
 * the pick wrote" stays true, and the 400,000 limit is judged on the text
 * as it will be sent. Nothing else about the transcript is changed.
 *
 * WHERE THE TRANSCRIPT IS KEPT. It is somebody's own words. It goes into the
 * form's Transcript box (the page's own form state) and into the note of
 * what the pick wrote, which is the same text held a second time by name,
 * not a copy. Nothing here logs it, stores it or puts it in an address.
 */
import { pickIntoBoxes, pickNoteWords } from '@/lib/pickedText';
import { recordTitle } from '@/lib/recordSources';
import { LIMITS } from './interviewLimits';

/** The note of what a pick wrote in each box, before any pick. */
export const NOTHING_PICKED = Object.freeze({ transcript: '', title: '' });

/** What the line says while the picked recording is being read. */
export const READING_WORDS = 'Reading the recording’s transcript…';

/** What the line says when the picked recording is not there any more (the route answers 404). */
export const GONE_WORDS = 'That recording is no longer there.';

/** What the line says when the read failed for any other reason. */
export const READ_FAILED_WORDS =
  'The recording could not be read. Pick it again, or paste the transcript.';

/** What the line says for a recording that answered with no transcript in it. */
export const NO_TRANSCRIPT_WORDS = 'That recording has no transcript to use. Nothing was filled.';

/** What a refusal adds when a box already holds something, which is still there. */
export const UNCHANGED_WORDS = 'The boxes are as they were.';

/** How to replace a transcript the pick left alone. */
export const REPLACE_WORDS =
  'To use the recording’s transcript, clear the Transcript box and pick again.';

/**
 * The form's sentence for a failed read. Never the error's own text: only
 * its status is looked at, to tell a recording that is gone from a read that
 * did not get through.
 *
 * @param {{ status?: number }|null|undefined} error what the read threw
 * @returns {string}
 */
export function recordingReadProblem(error) {
  return error?.status === 404 ? GONE_WORDS : READ_FAILED_WORDS;
}

const counted = (n) => n.toLocaleString('en-US');

/** The line for a transcript longer than an interview takes: how long it is, and the limit. */
export function tooLongWords(length) {
  return `That recording’s transcript is ${counted(length)} characters, and an interview takes ${counted(LIMITS.MAX_TRANSCRIPT)} at most. Nothing was filled.`;
}

/**
 * The recording's title as an interview's title: its own words (never the
 * server's stand-in), and only when they fit the Title box. A longer one is
 * left out, not cut.
 */
function titleFrom(recording) {
  const title = recordTitle(recording);
  return title.length <= LIMITS.MAX_TITLE ? title : '';
}

/** The boxes a pick may write, with the names the line calls them by. */
const TRANSCRIPT_BOX = Object.freeze(['transcript', 'transcript']);
const TITLE_BOX = Object.freeze(['title', 'title']);

/**
 * A stored transcript as the form holds and sends it: its text, with every
 * line ending as the one character a text box keeps (the header says why).
 * '' for anything that is not text.
 */
const asBoxText = (value) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '');

/**
 * Why nothing of this recording can be written, as the line to show, or ''
 * when its transcript can be used.
 */
function refusal(transcript) {
  if (!transcript.trim()) return NO_TRANSCRIPT_WORDS;
  return transcript.length > LIMITS.MAX_TRANSCRIPT ? tooLongWords(transcript.length) : '';
}

/**
 * The line for a refused recording: why, and, when a box already holds
 * something, that the boxes are as they were.
 */
function refusedLine(why, form, boxes) {
  const held = boxes.some(([name]) => String(form[name] ?? '').trim() !== '');
  return held ? `${why} ${UNCHANGED_WORDS}` : why;
}

/**
 * The form after a recording was picked and read.
 *
 * @param {{ transcript?: string, title?: string }} form the form as it is now, when the answer arrives
 * @param {{ transcript: string, title: string }} wrote what the last pick wrote in each box (NOTHING_PICKED before any)
 * @param {{ id: string, title: string, transcript: string }} recording the recording as `loadRecording` answered it
 * @param {{ withTitle?: boolean }} [options] `withTitle` when the form has a Title box to fill
 * @returns {{ patch: object, wrote: object, note: string }} the boxes to
 *   write (an empty patch when nothing may be written), the new note of what
 *   this pick wrote, and the line that says what happened
 */
export function formAfterPickedRecording(form, wrote, recording, { withTitle = false } = {}) {
  const transcript = asBoxText(recording?.transcript);
  const boxes = withTitle ? [TRANSCRIPT_BOX, TITLE_BOX] : [TRANSCRIPT_BOX];
  const refused = refusal(transcript);
  if (refused) return { patch: {}, wrote, note: refusedLine(refused, form, boxes) };

  const picked = { transcript, title: titleFrom(recording) };
  const pick = pickIntoBoxes(form, wrote, picked, boxes);
  const note = pickNoteWords('the recording', pick.outcomes);
  return {
    patch: pick.patch,
    wrote: { ...wrote, ...pick.wrote },
    note: pick.did.transcript === 'kept' ? `${note} ${REPLACE_WORDS}` : note,
  };
}

/**
 * The note of what a pick wrote, checked against what the boxes hold now. A
 * box that no longer holds exactly what the pick wrote has been typed in, so
 * its note is dropped and what is there is the owner's from then on, even if
 * they later type the same words back. Answers the same object when nothing
 * changed, so a caller can tell.
 *
 * @param {{ transcript: string, title: string }} wrote
 * @param {{ transcript?: string, title?: string }} form the form as it is now
 */
export function wroteStillHeld(wrote, form) {
  const stale = Object.keys(wrote).filter((name) => wrote[name] && form[name] !== wrote[name]);
  if (stale.length === 0) return wrote;
  return { ...wrote, ...Object.fromEntries(stale.map((name) => [name, ''])) };
}
