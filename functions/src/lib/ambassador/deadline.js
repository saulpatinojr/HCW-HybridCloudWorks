/**
 * deadline.js: the day an open application has to be submitted by.
 *
 * An application is given its program's closing date when it starts
 * (`applicationWindow.closes`). That date can change afterwards: the owner
 * corrects it on the program, a catalogue update brings a new one, or a
 * program that had none gets one. A copy taken once would then be out of
 * date, and the Dashboard, the Calendar and the Telegram reminders would say
 * the old day, or nothing at all.
 *
 * So the application follows its program's closing date until the owner
 * types a date of their own. The rule is the one a filled-in form box
 * follows (frontend/src/lib/pickedText.js): a box is refilled only while it
 * is empty or still holds exactly what was written into it.
 *
 *   - `submissionDeadline` is the box.
 *   - `deadlineFromProgram` is what the program wrote into it. Only the
 *     server sets it; a save from a client cannot.
 *
 * It follows only while the application is open (Interested, Preparing or
 * Ready). At Submitted the date that applied is written down and stays.
 *
 * Pure: the caller reads the records. Read by attention.js (the Dashboard
 * and Telegram), calendar/collectors.js and lifecycle.js (what the routes
 * answer), so the three cannot disagree.
 */
import { storedState } from './application-state.js';

/** The program's closing date as a day, or null when it names none. */
export const closingDate = (program) => {
  const closes = program?.applicationWindow?.closes;
  return typeof closes === 'string' && closes ? closes : null;
};

/**
 * Whether the application's deadline is the program's to fill: the box is
 * empty, or it still holds exactly the date the program gave it. An older
 * record has no `deadlineFromProgram`; a date in it cannot be told from one
 * the owner typed, so it is kept.
 */
export function holdsProgramDate(application) {
  const own = application?.submissionDeadline || null;
  if (!own) return true;
  return own === (application?.deadlineFromProgram || null);
}

/** Whether the application's deadline follows its program's closing date today. */
export function followsProgram(application, program) {
  if (!program || storedState(application, program) !== 'open') return false;
  return holdsProgramDate(application);
}

/**
 * The submission deadline that applies today: the program's closing date
 * while the application follows it, otherwise the date stored on the
 * application. A program that is gone leaves the stored date as it is.
 */
export function effectiveDeadline(application, program) {
  return followsProgram(application, program)
    ? closingDate(program)
    : application?.submissionDeadline || null;
}

/**
 * What a save that sends `submissionDeadline` writes beside it. A sent date
 * is the owner's from then on, so the program's mark is cleared; an empty
 * box, or the program's own date sent back, hands it back to the program.
 */
export function deadlineMarkFor(sent, program) {
  const closes = closingDate(program);
  return { deadlineFromProgram: sent && sent === closes ? closes : null };
}

/** What a new application, or a new cycle in the same record, starts with. */
export function startingDeadline(program) {
  const closes = closingDate(program);
  return { submissionDeadline: closes, deadlineFromProgram: closes };
}

/**
 * What the move to Submitted writes: the date that applied on that day, so
 * a later change to the program does not rewrite a finished application. It
 * keeps the program's mark, so an application set back to Preparing follows
 * the program again. Nothing when the application has its own date.
 */
export function deadlineAtSubmission(application, program) {
  if (!followsProgram(application, program)) return {};
  return startingDeadline(program);
}
