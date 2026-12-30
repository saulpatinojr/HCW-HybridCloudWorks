#!/usr/bin/env node
/**
 * Keeps ONE issue in step with what a scheduled check found.
 *
 * A check that finds a problem leaves an issue behind, so the problem is on
 * the work list and not only in a red run. The next run must not open a
 * second issue for the same problem, and a run that finds the problem gone
 * must close the issue. Each workflow wrote that as its own block of shell;
 * the weekly checks (.github/workflows/checks-weekly.yml) were the first two
 * to share this script.
 *
 * The caller says which of two states the check is in:
 *
 *   --state open     the check found something. With no issue open, one is
 *                    opened (`--title`, `--label`, the text in `--body-file`).
 *                    With one open, it is updated: `--update comment` (the
 *                    default) adds the text as a new comment, and
 *                    `--update body` replaces the issue's own text with it.
 *   --state closed   the check found nothing. An open issue is closed with
 *                    `--close-comment` as its last comment; with none open
 *                    nothing is written.
 *
 * HOW THE ISSUE IS FOUND. From the repository's own list of open issues
 * carrying `--label`, read with `gh api` from the REST route
 * `repos/{owner}/{repo}/issues`, newest first. Not with `gh issue list
 * --label`, which asks GitHub's search, and not with `--search`: search is
 * fuzzy, and its index can lag behind an issue made a minute ago (#1681).
 * That route also lists pull requests, which are left out. It reads the
 * newest 100; an issue older than 100 newer open ones with the same label
 * would not be found, and a second one would be opened.
 *
 *   --match title    (the default) the issue whose title is exactly
 *                    `--title`. An issue with a similar title is never
 *                    commented on or closed. For a label other issues share.
 *                    With two or more open under that exact title, the
 *                    newest is the one kept in step; the others are left as
 *                    they are, for a person to close.
 *   --match label    the newest open issue with the label, whatever its
 *                    title. For a label that exists only for this one issue,
 *                    so the issue is still found after someone edits its
 *                    title. With two or more open, again the newest.
 *
 * `--close-only-on-ref refs/heads/main` leaves the issue open when the run
 * is of any other branch (read from GITHUB_REF): a check started by hand on
 * a branch reads that branch's files, which are not the record.
 *
 * It talks to GitHub only through the `gh` program, which reads its token
 * from GH_TOKEN, so the job that calls it needs `issues: write` and nothing
 * else. It opens no file itself: the text file is read by `gh`, which fails
 * (exit 1 here) when the file is not there.
 *
 * Exit 0: the issue is in step. Exit 1: a `gh` call failed, and the message
 * says which. Exit 2: the arguments are wrong, and nothing was asked of
 * GitHub.
 *
 * Usage: node scripts/sync-issue.mjs --state open|closed --label <label> --title <title>
 *          [--match title|label] [--update comment|body] [--body-file <file>]
 *          [--close-comment <text>] [--close-only-on-ref <ref>] [--repo <owner/name>]
 */
import './lib/require-new-node.mjs';
import { spawnSync } from 'node:child_process';

/** Wrong arguments: exit 2, before anything is asked of GitHub. */
export class UsageError extends Error {}

/** How many open issues with the label are read: one page of the REST route, its largest. */
export const LIST_LIMIT = 100;

/** The REST route that lists a repository's open issues with one label, newest first. No search is involved. */
export const listRoute = (repo, label) => `repos/${repo}/issues?labels=${encodeURIComponent(label)}&state=open&per_page=${LIST_LIMIT}`;

const CHOICES = Object.freeze({
  state: ['open', 'closed'],
  match: ['title', 'label'],
  update: ['comment', 'body'],
});

/** Every flag takes one value. The name on the right is the option it sets. */
const FLAGS = Object.freeze({
  '--state': 'state',
  '--label': 'label',
  '--title': 'title',
  '--match': 'match',
  '--update': 'update',
  '--body-file': 'bodyFile',
  '--close-comment': 'closeComment',
  '--close-only-on-ref': 'closeOnlyOnRef',
  '--repo': 'repo',
});

export const USAGE =
  'Usage: node scripts/sync-issue.mjs --state open|closed --label <label> --title <title> [--match title|label] [--update comment|body] [--body-file <file>] [--close-comment <text>] [--close-only-on-ref <ref>] [--repo <owner/name>]';

/** The options a caller gave, with the defaults filled in and every rule about them checked. */
export function parseArgs(argv, env = process.env) {
  const options = { match: 'title', update: 'comment', repo: env.GITHUB_REPOSITORY ?? '' };
  for (let i = 0; i < argv.length; i += 2) {
    const name = FLAGS[argv[i]];
    if (!name) throw new UsageError(`Unknown argument: ${argv[i]}`);
    if (argv[i + 1] === undefined) throw new UsageError(`${argv[i]} needs a value`);
    options[name] = argv[i + 1];
  }
  for (const [name, allowed] of Object.entries(CHOICES)) {
    if (!allowed.includes(options[name])) throw new UsageError(`--${name} must be one of: ${allowed.join(', ')}`);
  }
  for (const [flag, name] of [['--label', 'label'], ['--title', 'title'], ['--repo (or GITHUB_REPOSITORY)', 'repo']]) {
    if (!options[name]) throw new UsageError(`${flag} is needed`);
  }
  if (options.state === 'open' && !options.bodyFile) throw new UsageError('--state open needs --body-file, the text of the issue or comment');
  if (options.state === 'closed' && !options.closeComment) throw new UsageError('--state closed needs --close-comment, the comment that says why the issue closes');
  return options;
}

/** Runs `gh` for real. A test passes its own function in place of this one. */
function runGh(args) {
  const done = spawnSync('gh', args, { encoding: 'utf8' });
  if (done.error) return { status: 1, stdout: '', stderr: done.error.message };
  return { status: done.status ?? 1, stdout: done.stdout ?? '', stderr: done.stderr ?? '' };
}

/** A `gh` call as the failure message names it: `gh issue close`, or for the list read, `gh api` and what it reads. */
const named = (args) => (args[0] === 'api' ? '`gh api` (the list of open issues)' : `\`gh ${args.slice(0, 2).join(' ')}\``);

/** One `gh` call. A failed one stops the script, naming the call: nothing after it can be trusted. */
function call(gh, args) {
  const done = gh(args);
  if (done.status !== 0) {
    const reason = String(done.stderr ?? '').trim().split('\n')[0] || `exit ${done.status}`;
    throw new Error(`${named(args)} failed: ${reason}`);
  }
  return String(done.stdout ?? '');
}

/** The number of the open issue this check keeps, or null when none is open. */
export function findIssue(gh, { repo, label, title, match }) {
  const issues = openIssues(call(gh, ['api', listRoute(repo, label)]));
  const found = match === 'label' ? issues[0] : issues.find((issue) => issue?.title === title);
  return Number.isInteger(found?.number) ? found.number : null;
}

/** The issues in the list route's answer, in its order. The route lists pull requests too; they carry `pull_request` and are dropped. */
function openIssues(listed) {
  let rows = null;
  try {
    rows = JSON.parse(listed);
  } catch {
    // Not JSON: refused below, with the same words as any other wrong answer.
  }
  if (!Array.isArray(rows)) throw new Error('The list of open issues did not come back as a list.');
  return rows.filter((row) => !row?.pull_request);
}

/** The check found nothing: close the open issue, if this run is allowed to. Returns the line to print. */
function close(gh, options, number, ref) {
  if (number === null) return 'Nothing to report, and no issue is open.';
  if (options.closeOnlyOnRef && ref !== options.closeOnlyOnRef) {
    return `Nothing to report, but this run is of ${ref || 'an unknown ref'}, not ${options.closeOnlyOnRef}, so #${number} is left open.`;
  }
  call(gh, ['issue', 'close', String(number), '--repo', options.repo, '--reason', 'completed', '--comment', options.closeComment]);
  return `Closed #${number}.`;
}

/** The check found something: open the issue, or update the open one. Returns the line to print. */
function report(gh, options, number) {
  if (number === null) {
    const url = call(gh, ['issue', 'create', '--repo', options.repo, '--title', options.title, '--label', options.label, '--body-file', options.bodyFile]).trim();
    return `Opened ${url || 'the issue'}.`;
  }
  if (options.update === 'body') {
    call(gh, ['issue', 'edit', String(number), '--repo', options.repo, '--body-file', options.bodyFile]);
    return `Replaced the text of #${number}.`;
  }
  call(gh, ['issue', 'comment', String(number), '--repo', options.repo, '--body-file', options.bodyFile]);
  return `Commented on #${number}.`;
}

/**
 * Brings the issue in step with `options.state` and returns the line that
 * says what was done.
 *
 * @param {ReturnType<typeof parseArgs>} options
 * @param {{gh?: (args: string[]) => {status: number, stdout?: string, stderr?: string}, ref?: string}} [io]
 */
export function syncIssue(options, { gh = runGh, ref = process.env.GITHUB_REF ?? '' } = {}) {
  const number = findIssue(gh, options);
  return options.state === 'closed' ? close(gh, options, number, ref) : report(gh, options, number);
}

export function main(argv, io = {}) {
  try {
    console.log(syncIssue(parseArgs(argv), io));
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n${USAGE}`);
      return 2;
    }
    console.error(error.message);
    return 1;
  }
}

// import.meta.main is Node's own answer to "is this the file node was started
// with" (see lib/require-new-node.mjs).
if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
