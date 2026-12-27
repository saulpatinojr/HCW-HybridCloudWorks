/**
 * program-technologies.js: the technologies a program names (#1985).
 *
 * A program can say which technologies it is about, so that a list of talks,
 * certifications or published pieces opened from one of its applications can
 * start on those technologies. The names come from the site's provider list,
 * the same list a talk's technologies are checked against, by the same
 * rules: the check is shared (cms/technology-list.js) and not copied here.
 *
 * The rules, the same as a talk's:
 *   - at most TECHNOLOGIES_MAX entries in one save, repeats included;
 *   - a name that is not on the list refuses the whole save (nothing is
 *     dropped quietly), and the sentence lists the names that are allowed;
 *   - each name is stored once, spelled as the list stores it, in the order
 *     sent;
 *   - an empty list, or null, clears the field;
 *   - a save that does not send the field leaves the stored list as it is.
 *
 * The field is optional. A program stored before the field existed has none,
 * and so does every program in the built-in catalogue; both read as an empty
 * list (programAnswer, below), and nothing is written to them to say so.
 */
import { namedTechnologies } from '../cms/stored-technologies.js';
import { checkTechnologies } from '../cms/technology-list.js';

/**
 * `technologies` as a program save sent it, checked: `{ value }` or
 * `{ error }`, as checkTechnologies answers. A value of `undefined` counts
 * as not sent and answers `{ value: undefined }`, which the validator leaves
 * out of the update, so the stored list is kept. No request can send
 * `undefined` (JSON has none); this is for code that calls the validator
 * directly.
 */
export function checkProgramTechnologies(sent) {
  if (sent === undefined) return { value: undefined };
  return checkTechnologies(sent ?? []);
}

/**
 * A stored program as a route answers it: `technologies` is always there and
 * always a list, empty for a program that names none. Every route that
 * answers a program goes through this, so a screen never has to ask whether
 * the field exists. Nothing is written; the stored program is not changed.
 */
export const programAnswer = (program) => ({
  ...program,
  technologies: namedTechnologies(program),
  // Always named, so the website can tell a server that keeps the field from one that does not.
  joining: program.joining ?? null,
});
