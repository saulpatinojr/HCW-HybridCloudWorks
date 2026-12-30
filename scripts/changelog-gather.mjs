#!/usr/bin/env node
/**
 * changelog-gather.mjs: check the changelog entries waiting in changelog.d/, show them, or move them
 * into CHANGELOG.md.
 *
 * Each pull request adds its changelog entry as a file of its own, changelog.d/<slug>.<section>.md, so
 * that two pull requests never edit the same lines of CHANGELOG.md (changelog.d/README.md has the steps
 * for people; lib/changelog-fragments.mjs has the rules). This is the command around those rules.
 *
 *   --check [--base <ref>]   Every file in changelog.d/ is a well-formed entry. With --base it also looks
 *                            at what the branch changed since it left <ref>: CHANGELOG.md may change only
 *                            by a gather or by a correction that adds no entry. <ref> may be the word
 *                            test-merge: the commit GitHub's test merge of a pull request was built on
 *                            (lib/changelog/base-ref.mjs says why the event's own base is not used). This is the step
 *                            "Changelog entries are files in changelog.d" of the required check in
 *                            .github/workflows/repository-policy.yml.
 *   --print                  The newest part of [Unreleased] as it would read with the waiting entries in it.
 *                            Writes nothing.
 *   --gather                 Moves every waiting entry to the top of its section in CHANGELOG.md and deletes
 *                            the entry files. Run it on a branch of its own from main, never inside a
 *                            feature pull request, and commit exactly what it changes. The result depends
 *                            only on the files (sections in a fixed order, entries by file name), so a
 *                            second run with nothing waiting changes nothing.
 *   --root <dir>             The repository to work in. Defaults to the one this script is in.
 *
 * It uses git and the files only: no network, no token, no packages.
 * Exit codes: 0 = fine, 1 = something to fix (each problem is printed), 2 = could not check.
 */
import './lib/require-new-node.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib/cli.mjs';
import {
  CHANGELOG,
  FOLDER,
  README,
  changelogEditProblems,
  fragmentProblems,
  gatherInto,
  isFragmentName,
  unreleasedPreview,
} from './lib/changelog-fragments.mjs';
import { resolveBase } from './lib/changelog/base-ref.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Raised when the check itself cannot be made (a bad ref, a missing file): exit 2, never a pass. */
class CannotCheck extends Error {}

/** Everything in changelog.d/ except its README, as `{ name, text }`; a folder there has no text. */
function readFolder(root) {
  const folder = path.join(root, FOLDER);
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.name !== README)
    .map((entry) => ({
      name: entry.name,
      text: entry.isFile() ? readFileSync(path.join(folder, entry.name), 'utf8') : null,
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** One line per problem in the folder, each starting with the file's path. */
function folderProblems(files) {
  return files.flatMap(({ name, text }) => {
    const where = `${FOLDER}/${name}`;
    if (text === null) return [`${where} is a folder; entries are files directly in ${FOLDER}/`];
    return fragmentProblems(name, text).map((problem) => `${where} ${problem}`);
  });
}

function gitIn(root) {
  return (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

/** The fragment files the branch deleted since `mergeBase`, with the text they had there. */
function deletedFragments(git, mergeBase) {
  const fields = git('diff', '--no-renames', '--name-status', '-z', mergeBase, 'HEAD', '--', FOLDER).split('\0');
  const deleted = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const name = path.posix.basename(fields[index + 1]);
    const direct = fields[index + 1] === `${FOLDER}/${name}`;
    if (fields[index] === 'D' && direct && isFragmentName(name)) {
      deleted.push({ name, text: git('show', `${mergeBase}:${FOLDER}/${name}`) });
    }
  }
  return deleted;
}

/** What the branch did to CHANGELOG.md since it left `base`, judged by the rules in the library. */
function editProblems(root, base) {
  const git = gitIn(root);
  try {
    const mergeBase = git('merge-base', resolveBase(base, git), 'HEAD').trim();
    return changelogEditProblems({
      baseChangelog: git('show', `${mergeBase}:${CHANGELOG}`),
      headChangelog: git('show', `HEAD:${CHANGELOG}`),
      deleted: deletedFragments(git, mergeBase),
    });
  } catch (error) {
    throw new CannotCheck(
      `Cannot compare with ${base}: ${String(error.message).split('\n')[0]}\nA check that cannot be made has not passed. Fix the ref or fetch the full history (fetch-depth: 0).`
    );
  }
}

function check(root, base) {
  const files = readFolder(root);
  const problems = [...folderProblems(files), ...(base ? editProblems(root, base) : [])];
  if (problems.length > 0) {
    console.error(`Changelog entries: ${problems.length} thing(s) to fix.\n`);
    for (const problem of problems) console.error(`- ${problem}`);
    console.error(`\nHow to add an entry: ${FOLDER}/${README}`);
    return 1;
  }
  console.log(`OK: ${files.length} changelog entr${files.length === 1 ? 'y is' : 'ies are'} waiting in ${FOLDER}/, each well formed.`);
  return 0;
}

/** The waiting entries, or the exit code that ends the run when one of them is not well formed. */
function validFragments(root) {
  const files = readFolder(root);
  const problems = folderProblems(files);
  if (problems.length === 0) return files;
  console.error('Not done: fix these first.\n');
  for (const problem of problems) console.error(`- ${problem}`);
  return null;
}

function readChangelog(root) {
  const text = readFileSync(path.join(root, CHANGELOG), 'utf8');
  if (text.includes('\r')) {
    throw new CannotCheck(`${CHANGELOG} has Windows line endings in this checkout; it is stored with Unix ones. Check it out again before gathering.`);
  }
  return text;
}

function print(root) {
  const files = validFragments(root);
  if (!files) return 1;
  process.stdout.write(unreleasedPreview(readChangelog(root), files));
  return 0;
}

function gather(root) {
  const files = validFragments(root);
  if (!files) return 1;
  if (files.length === 0) {
    console.log(`Nothing to gather: ${FOLDER}/ holds no entries.`);
    return 0;
  }
  writeFileSync(path.join(root, CHANGELOG), gatherInto(readChangelog(root), files));
  for (const { name } of files) rmSync(path.join(root, FOLDER, name));
  console.log(
    `Gathered ${files.length} entr${files.length === 1 ? 'y' : 'ies'} into ${CHANGELOG} and deleted ${files.length === 1 ? 'its file' : 'their files'}. Commit exactly this, on a branch of its own.`
  );
  return 0;
}

const USAGE = 'usage: changelog-gather.mjs --check [--base <ref>] | --print | --gather   [--root <dir>]';

function main(argv) {
  const { flags, options } = parseArgs(argv, { flags: ['check', 'print', 'gather'], options: ['base', 'root'] });
  const root = options.root ? path.resolve(options.root) : DEFAULT_ROOT;
  const chosen = ['check', 'print', 'gather'].filter((name) => flags[name]);
  if (chosen.length !== 1) throw new CannotCheck(USAGE);
  if (options.base !== undefined && !flags.check) throw new CannotCheck(`--base goes with --check.\n${USAGE}`);
  if (flags.check) return check(root, options.base);
  return flags.print ? print(root) : gather(root);
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
