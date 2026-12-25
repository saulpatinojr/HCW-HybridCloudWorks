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
 * empty, or it still holds exactly the date the program gave it.
 *
 * A record from before this rule has no `deadlineFromProgram` at all (a
 * record written since always has one, a date or null). Its date cannot be
 * told from one the owner typed, so it is kept, unless it is the very date
 * the program names today: then the two agree, and it follows from here.
 */
export function holdsProgramDate(application, program = null) {
  const own = application?.submissionDeadline || null;
  if (!own) return true;
  const marked = application?.deadlineFromProgram !== undefined;
  return own === (marked ? application.deadlineFromProgram || null : closingDate(program));
}

/** Whether the application's deadline follows its program's closing date today. */
export function followsProgram(application, program) {
  if (!program || storedState(application, program) !== 'open') return false;
  return holdsProgramDate(application, program);
}

/**
 * The submission deadline that applies today: the program's closing date
 * while the application follows it, otherwise the date stored on the
 * application. A program that is gone leaves the stored date as it is.
 *
 * A closing date that is already past is not taken up: it belongs to a
 * window that closed before this application held it, and saying it would
 * list the application as overdue for a day it was never given. A past date
 * the application already holds stays, overdue, as it always was. `today` is
 * a day (YYYY-MM-DD); without one, no date counts as past.
 */
export function effectiveDeadline(application, program, today = null) {
  const own = application?.submissionDeadline || null;
  if (!followsProgram(application, program)) return own;
  const closes = closingDate(program);
  return closes && today && closes < today && closes !== own ? null : closes;
}

/**
 * What a save that sends `submissionDeadline` writes beside it. A sent date
 * is the owner's from then on, so the program's mark is cleared; an empty
 * box, or the program's own date sent back, hands it back to the program.
 * (A tab that sends back a date the program has since moved away from keeps
 * that date as the owner's: it was sent, so it is what was meant.)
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
export function deadlineAtSubmission(application, program, today = null) {
  if (!followsProgram(application, program)) return {};
  const applied = effectiveDeadline(application, program, today);
  return { submissionDeadline: applied, deadlineFromProgram: applied };
}
