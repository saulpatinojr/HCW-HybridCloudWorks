/**
 * Every script in the repository that asks "was I started directly?" with
 * import.meta.main also stops on a Node.js too old to have that flag.
 *
 * Without the check, on such a Node.js the flag is undefined: the script runs
 * nothing, prints nothing and ends with exit 0, which a person or a workflow
 * reads as "all clear". The rule, and which of its two forms a file takes
 * (import the check, or write it into the file), is in
 * lib/entrypoint-form.mjs.
 *
 * This reads every JavaScript and TypeScript file git tracks, in any folder,
 * tests and installed packages left out. It is dependency-free and runnable on
 * its own, for check-oidc-owner.mjs's reason: a pull request that adds a
 * script to another package (the server code, an agent, a docs tool) may touch
 * nothing the scripts tests' path filter matches, so ci.yml runs this on every
 * pull request, and entrypoint-form.test.mjs uses the same functions.
 *
 *   node scripts/check-entrypoint-form.mjs
 *
 * Exit 0 and one line when clean; exit 1 naming each file and what to do
 * otherwise.
 */
import './lib/require-new-node.mjs';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProblems, isScript } from './lib/entrypoint-form.mjs';
import { trackedFiles } from './lib/version-pins.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every script git tracks, as a path from the repository root with forward slashes. */
export function listScripts(root = REPO) {
  return trackedFiles(root).filter(isScript);
}

/**
 * A reader for files under `root`: the text, or null when the file is gone or
 * is not an ordinary file. A symbolic link is never followed: O_NOFOLLOW makes
 * the open itself fail on one (the file it points to is read under its own
 * name when git tracks it). The file is opened once, and both the look at what
 * kind of file it is and the read use that open file, so nothing can be
 * swapped in between the two. O_NOFOLLOW is not defined on Windows, where CI
 * does not run this.
 */
export function readUnder(root = REPO) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  return (name) => {
    let opened;
    try {
      opened = openSync(join(root, name), flags);
      return fstatSync(opened).isFile() ? readFileSync(opened, 'utf8') : null;
    } catch {
      return null;
    } finally {
      if (opened !== undefined) closeSync(opened);
    }
  };
}

if (import.meta.main) {
  const files = listScripts();
  const problems = findProblems(files, readUnder());
  if (problems.length === 0) {
    console.log(`Every script that uses import.meta.main stops on a Node.js too old to have it; ${files.length} files read.`);
    process.exit(0);
  }
  console.error(`${problems.length} file(s) use import.meta.main without the check that stops a Node.js too old to have it:`);
  for (const { name, problem } of problems) console.error(`  ${name}: ${problem}`);
  console.error('Why, and which form a file takes, is in scripts/lib/entrypoint-form.mjs.');
  process.exit(1);
}
