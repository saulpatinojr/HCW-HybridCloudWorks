/**
 * The line under an application's Submission deadline box: where the date
 * comes from, and what the program says when the two differ.
 *
 * An open application follows its program's closing date until the owner
 * types a date of their own (the server's rule, functions/src/lib/
 * ambassador/deadline.js). The server answers `deadlineFollowsProgram`; a
 * server from before that rule answers nothing, and the box then holds only
 * the date copied when the application started. Either way, a box that does
 * not hold the program's date gets the program's date beside it, with a
 * button that puts it in the box.
 *
 * Pure: WorkspaceSections.jsx draws it.
 */
import { OPEN_STATES, currentState } from './states';

const day = (value) => (typeof value === 'string' ? value.slice(0, 10) : '');

/**
 * @param {object} application as the API answered it
 * @param {object|null} program its program
 * @param {string} typed what the Submission deadline box holds now
 * @returns {{ kind: 'follows'|'differs', closes: string }|null} null when
 *   there is nothing to say: no program, an application that is not open,
 *   or a box that agrees with a program the application does not follow
 */
export function deadlineNote(application, program, typed) {
  if (!application || !program) return null;
  if (!OPEN_STATES.includes(currentState(application.status))) return null;
  const closes = day(program.applicationWindow?.closes);
  const box = day(typed);
  const untouched = box === day(application.submissionDeadline);
  if (application.deadlineFollowsProgram === true && untouched) return { kind: 'follows', closes };
  return closes && box !== closes ? { kind: 'differs', closes } : null;
}
