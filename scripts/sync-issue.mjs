#!/usr/bin/env node
/**
 * Keeps ONE issue in step with what a scheduled check found.
 *
 * A check that finds a problem leaves an issue behind, so the problem is on
 * the work list and not only in a red run. The next run must not open a
 * second issue for the same problem, and a run that finds the problem gone
 * must close the issue. Each workflow wrote that as its own block of shell;
 * the weekly checks (.github/workflows/checks-weekly.yml) were the first two
 * to share this script, and the daily DNS audit (checks-daily.yml), the lab
 * supply-chain check and the workflow health check followed. Two jobs keep
 * their issue in shell on purpose (the daily certificate issue job and the
 * module pin check's report job): they hold `issues: write` and run no code
 * from the repository, this script included.
 *
 * The caller says which state the check is in:
 *
 *   --state open     the check found something. With no issue open, one is
 *                    opened (`--title`, `--label`, the text in `--body-file`).
 *                    With one open, it is updated: `--update comment` (the
 *                    default) adds the text as a new comment, and
 *                    `--update body` replaces the issue's own text with it.
 *   --state closed   the check found nothing. An open issue is closed with
 *                    `--close-comment` as its last comment; with none open
 *                    nothing is written.
 *   --state find     writes nothing: prints the open issue's number, or an
 *                    empty line when none is open. For a caller that has a
 *                    rule of its own about when to comment (the DNS audit).
 *
 * HOW THE ISSUE IS FOUND. From the repository's own list of open issues
 * carrying `--label`, read with `gh api` from the REST route
 * `repos/{owner}/{repo}/issues`, newest first. Not with `gh issue list
 * --label`, which asks GitHub's search, and not with `--search`: search is
 * fuzzy, and its index can lag behind an issue made a minute ago (#1681).
 * That route also lists pull requests, which are left out. It reads the
 * newest 100 (one page, the route's largest); an issue older than 100 newer open ones with the same label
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
 *   --match dated-title  the issue whose title is `--title` with any date at
 *                    its end: both titles are compared without a closing
 *                    ` (YYYY-MM-DD)`, which the open issue must have. For an
 *                    issue titled with the day it was opened.
 *
 * `--skip-repeat <marker>` is for a check that runs more often than its
 * findings change. Its report carries one hidden line that starts with the
 * marker (for example `<!-- workflow-health findings:`) and names what was
 * found. With an issue open, the comment is posted only when that line
 * differs from the last such line the workflow itself posted on the issue
 * (its text if the workflow opened it, then its comments, every page, read
 * through REST). Only posts by `github-actions[bot]` count: the repository
 * is public, and a line copied into someone else's comment must not silence
 * a report. A report with no such line is always posted, and so is one whose
 * earlier reports could not be read: a repeat costs less than a miss.
 *
 * `--close-only-on-ref refs/heads/main` leaves the issue open when the run
 * is of any other branch (read from GITHUB_REF): a check started by hand on
 * a branch reads that branch's files, which are not the record.
 *
 * It talks to GitHub only through the `gh` program, which reads its token
 * from GH_TOKEN, so the job that calls it needs `issues: write` and nothing
 * else. The text file is read by `gh`, which fails (exit 1 here) when the
 * file is not there; the script opens it itself only for `--skip-repeat`.
 *
 * Exit 0: the issue is in step. Exit 1: a `gh` call failed, and the message
 * says which. Exit 2: the arguments are wrong, and nothing was asked of
 * GitHub.
 *
 * Usage: node scripts/sync-issue.mjs --state open|closed|find --label <label> --title <title>
 *          [--match title|label|dated-title] [--update comment|body] [--skip-repeat <marker>] [--body-file <file>]
 *          [--close-comment <text>] [--close-only-on-ref <ref>] [--repo <owner/name>]
 */
import './lib/require-new-node.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Wrong arguments: exit 2, before anything is asked of GitHub. */
export class UsageError extends Error {}

/** How many open issues with the label are read: one page of the REST route, its largest. */
export const LIST_LIMIT = 100;

/**
 * The most text one `gh` call may print before Node gives up on it. Node's own
 * limit is 1 MiB, which a long list of issues, or an issue with many long
 * reports, can pass; the call then fails (`ENOBUFS`), and for `--skip-repeat`
 * that would mean every report is posted again. The reads below also ask
 * `gh` for only the fields and lines the script uses, so this is headroom,
 * not the plan.
 */
export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** What the script keeps of each listed issue: its number and title, with pull requests (which the route lists too) left out. */
export const LIST_FIELDS = '[.[] | select(.pull_request | not) | {number, title}]';

/** The REST route that lists a repository's open issues with one label, newest first. No search is involved. */
export const listRoute = (repo, label) => `repos/${repo}/issues?labels=${encodeURIComponent(label)}&state=open&per_page=${LIST_LIMIT}`;

const CHOICES = Object.freeze({
  state: ['open', 'closed', 'find'],
  match: ['title', 'label', 'dated-title'],
  update: ['comment', 'body'],
});

/** Every flag takes one value. The name on the right is the option it sets. */
const FLAGS = Object.freeze({
  '--state': 'state',
  '--label': 'label',
  '--title': 'title',
  '--match': 'match',
  '--update': 'update',
  '--skip-repeat': 'skipRepeat',
  '--body-file': 'bodyFile',
  '--close-comment': 'closeComment',
  '--close-only-on-ref': 'closeOnlyOnRef',
  '--repo': 'repo',
});

export const USAGE =
  'Usage: node scripts/sync-issue.mjs --state open|closed|find --label <label> --title <title> [--match title|label|dated-title] [--update comment|body] [--skip-repeat <marker>] [--body-file <file>] [--close-comment <text>] [--close-only-on-ref <ref>] [--repo <owner/name>]';

/** The login a workflow's own token posts under, as the REST API names it. */
export const ACTIONS_BOT = 'github-actions[bot]';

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
  checkStateNeeds(options);
  return options;
}

/** What each state cannot work without, and the one pair of options that contradict each other. */
function checkStateNeeds(options) {
  if (options.state === 'open' && !options.bodyFile) throw new UsageError('--state open needs --body-file, the text of the issue or comment');
  if (options.state === 'closed' && !options.closeComment) throw new UsageError('--state closed needs --close-comment, the comment that says why the issue closes');
  if (options.skipRepeat && options.update === 'body') throw new UsageError('--skip-repeat decides whether to comment, so it cannot go with --update body');
}

/** Runs one program and returns its exit code and what it printed, however long (up to MAX_OUTPUT_BYTES). */
export function runProgram(program, args) {
  const done = spawnSync(program, args, { encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES });
  if (done.error) return { status: 1, stdout: '', stderr: done.error.message };
  return { status: done.status ?? 1, stdout: done.stdout ?? '', stderr: done.stderr ?? '' };
}

/** Runs `gh` for real. A test passes its own function in place of this one. */
const runGh = (args) => runProgram('gh', args);

/** What each `gh api` read is for, by the shape of its route; the first that matches names the call. */
const READS = Object.freeze([
  [/\/issues\/(\d+)\/comments/, (number) => `the comments on #${number}`],
  [/\/issues\/(\d+)$/, (number) => `the text of #${number}`],
  [/\/issues\?/, () => 'the list of open issues'],
]);

/** What a `gh api` call reads, in words; the route itself when it is none of the reads above. */
function readOf(route) {
  for (const [shape, words] of READS) {
    const found = shape.exec(route);
    if (found) return words(found[1]);
  }
  return route;
}

/** A `gh` call as the failure message names it: `gh issue close`, or for a read, `gh api` and what it reads. */
const named = (args) => (args[0] === 'api' ? `\`gh api\` (${readOf(String(args[1] ?? ''))})` : `\`gh ${args.slice(0, 2).join(' ')}\``);

/** One `gh` call. A failed one stops the script, naming the call: nothing after it can be trusted. */
function call(gh, args) {
  const done = gh(args);
  if (done.status !== 0) {
    const reason = String(done.stderr ?? '').trim().split('\n')[0] || `exit ${done.status}`;
    throw new Error(`${named(args)} failed: ${reason}`);
  }
  return String(done.stdout ?? '');
}

/** A date in brackets closing a title, as an issue titled with the day it was opened has. */
const DATED = / \(\d{4}-\d{2}-\d{2}\)$/;
const undated = (title) => String(title ?? '').replace(DATED, '');

/** How each `--match` decides that a listed issue is the one. */
const MATCHERS = Object.freeze({
  label: () => true,
  title: (issue, title) => issue?.title === title,
  'dated-title': (issue, title) => DATED.test(issue?.title ?? '') && undated(issue.title) === undated(title),
});

/** The number of the open issue this check keeps, or null when none is open. */
export function findIssue(gh, { repo, label, title, match }) {
  const wanted = MATCHERS[match];
  const found = openIssues(call(gh, ['api', listRoute(repo, label), '--jq', LIST_FIELDS])).find((issue) => wanted(issue, title));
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

/** The last line that starts with `marker` in a list of texts, read in order, without the spaces at its end; '' when there is none. */
export function lastMarked(texts, marker) {
  const lines = texts.flatMap((text) => String(text ?? '').split('\n')).map((line) => line.trimEnd());
  return lines.filter((line) => line.startsWith(marker)).at(-1) ?? '';
}

/**
 * The `--jq` that keeps, of one post, only the lines that start with `marker`,
 * and only when the workflow's own token wrote the post. So `gh` hands back a
 * few short lines, not every report in full. The marker is written into the
 * expression as a quoted string (JSON's quoting is also jq's).
 */
export const ownMarkedLines = (marker) =>
  `select(.user.login == "${ACTIONS_BOT}") | (.body // "") | split("\n")[] | select(startswith(${JSON.stringify(marker)}))`;

/** The marker lines of every report the workflow itself posted on the issue, oldest first: from its text if the workflow opened it, then from its comments, every page. */
function ownReports(gh, repo, number, marker) {
  const lines = ownMarkedLines(marker);
  const issue = call(gh, ['api', `repos/${repo}/issues/${number}`, '--jq', lines]);
  const comments = call(gh, ['api', `repos/${repo}/issues/${number}/comments?per_page=100`, '--paginate', '--jq', `.[] | ${lines}`]);
  return [issue, comments];
}

/** Whether the issue's last report by the workflow already carries this report's marker line (`--skip-repeat`). */
function isRepeat(gh, options, number, read) {
  const mine = lastMarked([read(options.bodyFile)], options.skipRepeat);
  if (!mine) return false;
  try {
    return lastMarked(ownReports(gh, options.repo, number, options.skipRepeat), options.skipRepeat) === mine;
  } catch (error) {
    console.log(`::warning::The earlier reports on #${number} could not be read, so this one is posted. ${error.message}`);
    return false;
  }
}

/** The check found nothing: close the open issue, if this run is allowed to. Returns the line to print. */
function close(gh, options, number, { ref }) {
  if (number === null) return 'Nothing to report, and no issue is open.';
  if (options.closeOnlyOnRef && ref !== options.closeOnlyOnRef) {
    return `Nothing to report, but this run is of ${ref || 'an unknown ref'}, not ${options.closeOnlyOnRef}, so #${number} is left open.`;
  }
  call(gh, ['issue', 'close', String(number), '--repo', options.repo, '--reason', 'completed', '--comment', options.closeComment]);
  return `Closed #${number}.`;
}

/** The check found something: open the issue, or update the open one. Returns the line to print. */
function report(gh, options, number, { read }) {
  if (number === null) return open(gh, options);
  if (options.update === 'body') {
    call(gh, ['issue', 'edit', String(number), '--repo', options.repo, '--body-file', options.bodyFile]);
    return `Replaced the text of #${number}.`;
  }
  if (options.skipRepeat && isRepeat(gh, options, number, read)) return `#${number} already carries this report; no new comment.`;
  call(gh, ['issue', 'comment', String(number), '--repo', options.repo, '--body-file', options.bodyFile]);
  return `Commented on #${number}.`;
}

/** Opens the issue, with its title, its label and the text. */
function open(gh, options) {
  const url = call(gh, ['issue', 'create', '--repo', options.repo, '--title', options.title, '--label', options.label, '--body-file', options.bodyFile]).trim();
  return `Opened ${url || 'the issue'}.`;
}

/** `--state find`: the number alone, or an empty line. Nothing is written. */
const number = (gh, options, found) => (found === null ? '' : String(found));

/** What each `--state` does once the issue has been looked for. */
const STATES = Object.freeze({ open: report, closed: close, find: number });

/**
 * Brings the issue in step with `options.state` and returns the line that
 * says what was done.
 *
 * @param {ReturnType<typeof parseArgs>} options
 * @param {{gh?: (args: string[]) => {status: number, stdout?: string, stderr?: string}, ref?: string, read?: (path: string) => string}} [io]
 */
export function syncIssue(options, { gh = runGh, ref = process.env.GITHUB_REF ?? '', read = (path) => readFileSync(path, 'utf8') } = {}) {
  return STATES[options.state](gh, options, findIssue(gh, options), { ref, read });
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
