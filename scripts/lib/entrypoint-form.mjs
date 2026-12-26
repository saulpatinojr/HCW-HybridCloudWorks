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

/** The flag, put together from its parts so this file does not use it. */
const FLAG = ['import', 'meta', 'main'].join('.');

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
 * Files that mention the object the flag hangs on without using it: the tool
 * that reads other files' code names it in a string. Listed by a person; a
 * test fails when an entry no longer needs to be here.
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

const BLOCK_AT_LINE_START = /^[ \t]*\/\*[\s\S]*?\*\/[ \t]*/gm;
const LINE_COMMENT = /^[ \t]*\/\/.*$/gm;

/**
 * A file's text without its comments, as far as that can be told without
 * parsing it: a block comment that opens at the start of a line is taken out
 * up to where it closes (code after it on the same line stays), and so is a
 * line that starts with //. A comment that follows code on its line stays,
 * which can only make the rule report more, never less.
 */
export function withoutComments(text) {
  let code = text;
  for (;;) {
    const next = code.replace(BLOCK_AT_LINE_START, '').replace(LINE_COMMENT, '');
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

/**
 * What is wrong with how a file takes the check, or '' when nothing is.
 *
 * @param {string} name the file's path from the repository root, with forward slashes
 * @param {string} code its text with the comments taken out (withoutComments)
 */
export function checkProblem(name, code) {
  if (name === CHECK || !reachesFlag(code)) return '';
  if (!usesFlag(code) && NAMES_IT_ONLY.includes(name)) return '';
  const imported = code.match(IMPORT_LINE);
  if (!importsTheCheck(name)) {
    if (imported) return `imports the check, which is not there when the file is used without scripts/. Take the import out and ${WRITE_IT_OUT}`;
    if (hasWrittenOutCheck(code)) return '';
    if (CARRIES_ITS_OWN.includes(name)) return `does not have the check written out: ${WRITE_IT_OUT}`;
    return (
      `uses ${FLAG} and does not have the check written out. It is outside ${Object.keys(IMPORTS_THE_CHECK).join(' and ')}, ` +
      `so it may be copied or deployed without scripts/: ${WRITE_IT_OUT}. If the whole repository is always checked out ` +
      'wherever this file runs, add its folder to IMPORTS_THE_CHECK in scripts/lib/entrypoint-form.mjs with the reason, ' +
      `and add the line ${importLineFor(name)}`
    );
  }
  const line = importLineFor(name);
  if (!imported) return `uses ${FLAG} without importing the check: add the line ${line}`;
  // The path has to lead to the check itself, from the folder the script is in.
  return posix.join(posix.dirname(name), imported[1]) === CHECK ? '' : `imports the check by a path that does not lead to it: the line is ${line}`;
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
