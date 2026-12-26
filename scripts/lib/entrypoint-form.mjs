/**
 * The rule every script in this repository is held to when it asks "was I
 * started directly?" (the flag Node.js gives a file for that is spelled out
 * in FLAG below).
 *
 * Node.js only has the flag from 24.2.0, and from 22.18.0 in the 22 line. On
 * an older Node.js it is undefined, so a guard built on it is never true: the
 * script runs nothing, prints nothing and ends with exit 0, which a person or
 * a workflow reads as "all clear". So a script that uses the flag must also
 * take the check that stops such a Node.js with a message and exit 1. There
 * are two ways to take it, and where the file lives decides which:
 *
 *  - **Import it**, when the file is in one of the folders in
 *    IMPORTS_THE_CHECK. Those folders are only ever used from a checkout of
 *    the whole repository, so scripts/lib/require-new-node.mjs is always
 *    beside them. One line, a relative path, nothing else:
 *    `import './lib/require-new-node.mjs';`
 *  - **Write it into the file**, everywhere else. A file in another package
 *    (the server code, an agent, a role's helper) is copied or deployed
 *    without scripts/, so an import of the check would fail there. It carries
 *    the block that starts `if (typeof <the flag> !== 'boolean') {` and ends
 *    with `process.exit(1);`. Copy it from scripts/addons/check-guide-drift.mjs.
 *    This is the default because it works in both cases.
 *
 * To let a new folder import the check instead, add it to IMPORTS_THE_CHECK
 * with the reason it always has the whole repository around it.
 *
 * This file imports nothing from npm and nothing that reads the disk, so the
 * website's test (frontend/scripts/entrypoint-form.test.js) and the check that
 * runs on every pull request (scripts/check-entrypoint-form.mjs) use the same
 * rule. It never spells the flag out in code, only in FLAG, so the rule does
 * not find itself.
 */
import { posix } from 'node:path';

/** The object the flag is a part of, and the flag, each put together from its parts so this file does not use them. */
const META = ['import', 'meta'].join('.');
const FLAG = `${META}.main`;

/** The shared check. A script imports it; importing it is the check. */
export const CHECK = 'scripts/lib/require-new-node.mjs';

/** The file whose written-out block is the one to copy. */
const COPY_FROM = 'scripts/addons/check-guide-drift.mjs';

/**
 * Folders whose scripts import the check, each with why the whole repository
 * is always there when they run. A script anywhere else writes the check out.
 */
export const IMPORTS_THE_CHECK = Object.freeze({
  'scripts/': 'run from a checkout by a person or a workflow step; nothing ships this folder on its own',
  'frontend/scripts/': "the website's build scripts, run by npm in a checkout of the whole repository",
});

/**
 * Files inside those folders that travel without the rest, so they write the
 * check out like a file in any other folder.
 */
export const CARRIES_ITS_OWN = Object.freeze([
  // Fetched with only its two neighbours by the add-on repositories (the sparse checkout in addon-guide-check.yml).
  COPY_FROM,
]);

/**
 * Files that name the import.meta object (the object the flag is a part of)
 * without reading the flag: the tool that reads other files' code names it in
 * a string. Listed by a person; a test fails when an entry no longer needs to
 * be here.
 */
export const NAMES_IT_ONLY = Object.freeze([
  'scripts/lib/js-file-reads/evaluate-objects.mjs',
  'scripts/lib/js-file-reads/values.mjs',
]);

/** Whether a tracked file is code the rule reads: JavaScript or TypeScript, not a test, not an installed package. */
export function isScript(name) {
  if (!/\.(mjs|cjs|js|jsx|mts|cts|ts|tsx)$/.test(name)) return false;
  if (/\.(test|spec)\.[a-z]+$/.test(name)) return false;
  return !name.split('/').includes('node_modules');
}

const BLOCKS_AT_LINE_START = /^[ \t]*(?:\/\*[\s\S]*?\*\/[ \t]*)+/gm;
const LINE_COMMENT = /^[ \t]*\/\/.*$/gm;

/**
 * A file's text without its comments, as far as that can be told without
 * parsing it: block comments that open at the start of a line are taken out
 * up to where they close (code after them on the same line stays), and so is
 * a line that starts with //. A comment that follows code on its line stays.
 *
 * What reading text cannot tell, so the rule can be wrong there (none of
 * these is in the repository, and each takes some effort to write):
 *  - a block comment that opens after code on its line and runs over the next
 *    lines: an import line or a written-out block inside it still counts;
 *  - a string that runs over several lines: an import line inside it counts,
 *    and a line inside it that starts like a comment is taken out;
 *  - a written-out block placed where it never runs.
 */
export function withoutComments(text) {
  let code = text;
  for (;;) {
    // Without a closing mark left there is no block comment to take out, and looking for one would read
    // to the end of the file once for every line that opens one.
    const blocksOut = code.includes('*/') ? code.replace(BLOCKS_AT_LINE_START, '') : code;
    const next = blocksOut.replace(LINE_COMMENT, '');
    if (next === code) return code;
    code = next;
  }
}

/** The flag written plainly. */
const PLAIN = /import\.meta\.main\b/;

/**
 * Any way the code can reach the flag: written plainly, split over lines,
 * looked up by name with square brackets, or by keeping the whole object under
 * another name. Reading one of the object's other parts is not a use.
 */
const REACHES = /import\s*\.\s*meta\b(?!\s*\??\.\s*(?:url|dirname|filename|resolve|env|glob|hot)\b)/;

/** Whether the code (comments already out) uses the flag plainly. */
export const usesFlag = (code) => PLAIN.test(code);

/** Whether the code (comments already out) can reach the flag in any way. */
export const reachesFlag = (code) => REACHES.test(code);

/** The written-out form: the test for the flag, and an exit 1 inside its block. */
const WRITTEN_OUT = /^if \(typeof import\.meta\.main !== 'boolean'\) \{\n(?:(?: .*)?\n)*? {2}process\.exit\(1\);\n\}$/m;

/** Whether the code (comments already out) has the check written out. */
export const hasWrittenOutCheck = (code) => WRITTEN_OUT.test(code);

/** Any import of the check, whatever it takes from it. */
const ANY_IMPORT = /require-new-node\.mjs['"]/;

/** A line that imports the check and nothing else, by a relative path. */
const IMPORT_LINE = /^import ['"](\.{1,2}\/[^'"\n]*require-new-node\.mjs)['"];$/m;

/** The import line a script at `name` needs. */
export function importLineFor(name) {
  const path = posix.relative(posix.dirname(name), CHECK);
  return `import '${path.startsWith('.') ? path : `./${path}`}';`;
}

/** Whether a file at `name` imports the check (true) or writes it out (false). */
export function importsTheCheck(name) {
  return !CARRIES_ITS_OWN.includes(name) && Object.keys(IMPORTS_THE_CHECK).some((folder) => name.startsWith(folder));
}

const WRITE_IT_OUT = `write the check into the file (copy the block that starts "if (typeof ${FLAG} !== 'boolean') {" from ${COPY_FROM})`;

/** What to say when the object is used in a way the rule cannot read. */
const UNREAD =
  `uses ${META} in a way this rule cannot read (not followed by one of its parts the rule knows), so it may read ${FLAG}. ` +
  `If it does, write ${FLAG} plainly and run this check again to see which form of the check the file needs. ` +
  `If it only reads another part of ${META}, add that part to REACHES in scripts/lib/entrypoint-form.mjs. ` +
  `If it only names ${META} in a string, add the file to NAMES_IT_ONLY there.`;

/** What is wrong in a file that writes the check out, or '' when nothing is. */
function writtenOutProblem(name, code) {
  if (ANY_IMPORT.test(code)) return `imports the check, which is not there when the file is used without scripts/. Take the import out and ${WRITE_IT_OUT}`;
  if (hasWrittenOutCheck(code)) return '';
  if (CARRIES_ITS_OWN.includes(name)) return `does not have the check written out: ${WRITE_IT_OUT}`;
  return (
    `uses ${FLAG} and does not have the check written out. It is outside ${Object.keys(IMPORTS_THE_CHECK).join(' and ')}, ` +
    `so it may be copied or deployed without scripts/: ${WRITE_IT_OUT}. If the whole repository is always checked out ` +
    'wherever this file runs, add its folder to IMPORTS_THE_CHECK in scripts/lib/entrypoint-form.mjs with the reason, ' +
    `and add the line ${importLineFor(name)}`
  );
}

/** What is wrong in a file that imports the check, or '' when nothing is. */
function importedProblem(name, code) {
  const line = importLineFor(name);
  const imported = code.match(IMPORT_LINE);
  if (!imported) return `uses ${FLAG} without importing the check: add the line ${line}`;
  // The path has to lead to the check itself, from the folder the script is in.
  return posix.join(posix.dirname(name), imported[1]) === CHECK ? '' : `imports the check by a path that does not lead to it: the line is ${line}`;
}

/**
 * What is wrong with how a file takes the check, or '' when nothing is.
 *
 * @param {string} name the file's path from the repository root, with forward slashes
 * @param {string} code its text with the comments taken out (withoutComments)
 */
export function checkProblem(name, code) {
  if (name === CHECK || !reachesFlag(code)) return '';
  const problem = importsTheCheck(name) ? importedProblem(name, code) : writtenOutProblem(name, code);
  if (usesFlag(code) || !problem) return problem;
  // The flag is not written plainly, but the object it is a part of is used in a way that could read it,
  // and the file does not have the check: say that, unless a person has listed the file as only naming it.
  return NAMES_IT_ONLY.includes(name) ? '' : UNREAD;
}

/**
 * Every file among `files` that takes the check wrongly, as `{ name, problem }`.
 *
 * @param {string[]} files paths from the repository root, with forward slashes
 * @param {(name: string) => string | null} read the file's text, or null to pass it over
 */
export function findProblems(files, read) {
  const found = [];
  for (const name of files.filter(isScript)) {
    const text = read(name);
    if (text === null) continue;
    const problem = checkProblem(name, withoutComments(text));
    if (problem) found.push({ name, problem });
  }
  return found;
}
