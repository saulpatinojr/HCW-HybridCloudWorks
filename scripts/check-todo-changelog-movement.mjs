// TODO.md's handling rule says: "Completed items are removed from this file
// after the corresponding regular entry is present in CHANGELOG.md." Until
// 2026-09-02 that rule was prose, which means it held exactly as long as
// every editor remembered it. This makes it a gate.
//
// The check: any T-identifier present in TODO.md at the pull request's base
// but absent from TODO.md at its head must appear in CHANGELOG.md at the
// head. Identifiers that merely move or renumber within TODO.md still exist
// at the head and pass; identifiers recorded in the CHANGELOG at any earlier
// point also pass, because the CHANGELOG only grows.
//
// Since 2026-12-30 a pull request adds its changelog entry as a file of its
// own in changelog.d/ (scripts/changelog-gather.mjs moves them into
// CHANGELOG.md later). An entry waiting there is a changelog entry, so its
// text is read with CHANGELOG.md's.
//
// Failure mode is deliberate: if the base version of TODO.md cannot be read
// (a bad ref, a shallow clone), this exits non-zero with a message naming
// the environment problem rather than passing silently — a policy gate that
// cannot evaluate has not evaluated (the distinction .claude/CLAUDE.md calls
// a reporting failure versus a real one).
//
// Usage: node scripts/check-todo-changelog-movement.mjs --base <ref>
// <ref> may be the word test-merge: the commit GitHub's test merge of a pull
// request was built on, which the workflow uses because the event's own base
// commit can be older than that (lib/changelog/base-ref.mjs).
// Exit codes: 0 = rule holds, 1 = violation (ids named), 2 = cannot evaluate.

import './lib/require-new-node.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveBase } from './lib/changelog/base-ref.mjs';

const T_ID = /\bT-\d+\b/g;

export function extractIds(text) {
  return new Set(String(text ?? '').match(T_ID) ?? []);
}

// Returns the T-ids removed from TODO.md that CHANGELOG.md does not carry,
// sorted for stable output. Empty array = the rule holds.
export function findUnrecordedRemovals(baseTodo, headTodo, changelog) {
  const headIds = extractIds(headTodo);
  const changelogIds = extractIds(changelog);
  return [...extractIds(baseTodo)]
    .filter((id) => !headIds.has(id) && !changelogIds.has(id))
    .sort();
}

// CHANGELOG.md and every entry file waiting in changelog.d/, as one text.
export function recordedText(root = '.') {
  const folder = path.join(root, 'changelog.d');
  const waiting = existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith('.md') && name !== 'README.md')
        .sort()
        .map((name) => readFileSync(path.join(folder, name), 'utf8'))
    : [];
  return [readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), ...waiting].join('\n');
}

function main() {
  const baseFlag = process.argv.indexOf('--base');
  const baseRef = baseFlag !== -1 ? process.argv[baseFlag + 1] : undefined;
  if (!baseRef) {
    console.error('usage: check-todo-changelog-movement.mjs --base <ref>');
    process.exit(2);
  }

  let baseTodo;
  try {
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    baseTodo = git('show', `${resolveBase(baseRef, git)}:TODO.md`);
  } catch (error) {
    console.error(
      `Cannot read TODO.md at base ${baseRef}: ${error.message}\n` +
        'A gate that cannot evaluate has not evaluated — fix the ref or the ' +
        'fetch depth rather than skipping this check.'
    );
    process.exit(2);
  }

  const headTodo = readFileSync('TODO.md', 'utf8');
  const changelog = recordedText();

  const missing = findUnrecordedRemovals(baseTodo, headTodo, changelog);
  if (missing.length > 0) {
    console.error(
      `These identifiers left TODO.md without a changelog entry: ${missing.join(', ')}\n` +
        "TODO.md's handling rule: completed items are removed only after the " +
        'corresponding entry is present in CHANGELOG.md. Add the entry in ' +
        'the same pull request, as a file in changelog.d/ (its README.md ' +
        'says how), or restore the item.'
    );
    process.exit(1);
  }

  console.log(
    'OK: every identifier removed from TODO.md is recorded in CHANGELOG.md or in an entry waiting in changelog.d/.'
  );
}

if (import.meta.main) {
  main();
}
