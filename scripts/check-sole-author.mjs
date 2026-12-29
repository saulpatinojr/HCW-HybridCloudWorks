#!/usr/bin/env node
/**
 * Stops a pull request that credits anyone but the owner.
 *
 * Owner rule, 2026-12-28: "on this entire site, nothing is co-authored,
 * co-engineered or co-anything - I am the sole author, creator and owner."
 * The rule in full, and how to work with it, is in .claude/CLAUDE.md under
 * "One author, and no shared credit".
 *
 * HOW A CREDIT REACHES main. A squash merge turns a pull request into one
 * commit. GitHub names the person who OPENED the pull request as its author,
 * and adds a "Co-authored-by" line for every other person who wrote one of
 * its commits, and for every such line already in a commit message. It does
 * so even with the default message set to blank. So a commit that a tool
 * saved under its own name is enough, with no credit line typed anywhere:
 * that is how #2457 got one. That is why this looks at names and at words.
 *
 * WHAT IT READS
 *   a pull request     who opened it, its title and description, and the
 *                      author, the committer and the message of every commit
 *   a merge queue      the commit GitHub is about to put on main
 *   a push to main     the commit that landed, to report a credit typed into
 *                      the merge box, which no earlier check can see
 *
 * AUTOMATION IS NOT BLOCKED. Dependabot (GitHub's updater of packages) and
 * this repository's own app open pull requests under their own names. They
 * are listed in lib/sole-author/names.mjs and pass. Dependabot's descriptions
 * are not read either, because they quote other projects' release notes,
 * credits included.
 *
 * ONE LINE IN A DESCRIPTION IS ONLY NOTED. The GitHub connection of a Claude
 * cloud session puts CLOUD_FOOTER under every description it saves, and puts
 * it back when the session edits it out (seen on #2460). The session cannot
 * prevent that, and the line stays on the pull request's page: a description
 * is not part of the merged commit here. The owner can delete it with Edit.
 *
 * It uses git and the event file only: no network, no token, no packages.
 *
 * Usage: node scripts/check-sole-author.mjs            (this branch, before a push)
 *        node scripts/check-sole-author.mjs --base <ref> --head <ref>
 *        In GitHub Actions it reads the event by itself.
 * Exit codes: 0 = clean, 1 = a credit was found, 2 = could not check.
 */
import './lib/require-new-node.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { explain } from './lib/sole-author/explain.mjs';
import { clean } from './lib/sole-author/log-text.mjs';
import { review } from './lib/sole-author/review.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

/** The commits in `head` that are in none of `not`. */
export function readCommits(head, not, run = git) {
  const out = run('log', '-z', '--format=%H%n%an%n%ae%n%cn%n%ce%n%B', '--end-of-options', head, ...not.map((ref) => `^${ref}`));
  return out.split('\0').filter(Boolean).map((record) => {
    const [sha, authorName, authorEmail, committerName, committerEmail, ...message] = record.split('\n');
    return { sha, authorName, authorEmail, committerName, committerEmail, message: message.join('\n') };
  });
}

/** Which commits to read, and what surrounds them, from GitHub's event file. */
export function readEvent(event, payload) {
  if (event === 'pull_request') {
    const pull = payload.pull_request;
    return {
      event,
      head: pull.head.sha,
      base: pull.base.sha,
      baseRef: pull.base.ref,
      number: pull.number,
      pull: { opener: pull.user.login, title: pull.title, body: pull.body },
    };
  }
  if (event === 'merge_group') return { event, head: payload.merge_group.head_sha, base: payload.merge_group.base_sha };
  if (event === 'push') return { event, head: payload.after, base: payload.before };
  throw new Error(`this check has no rule for the event "${event}"`);
}

function main() {
  const flag = (name) => {
    const at = process.argv.indexOf(name);
    return at === -1 ? undefined : process.argv[at + 1];
  };

  let change;
  let commits;
  try {
    const byHand = flag('--base') || flag('--head') || !process.env.GITHUB_EVENT_PATH;
    change = byHand
      ? { event: 'pull_request', head: flag('--head') ?? 'HEAD', base: flag('--base') ?? 'origin/main' }
      : readEvent(process.env.GITHUB_EVENT_NAME, JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')));
    const not = [change.base];
    // The base can be older than the main this branch was last brought up to
    // date with; main's own commits are not this pull request's.
    const newest = `refs/remotes/origin/${change.baseRef}`;
    if (change.baseRef && git('for-each-ref', newest)) not.push(newest);
    commits = readCommits(change.head, not);
    if (commits.length === 0) throw new Error(`no commit found between ${not.join(', ')} and ${change.head}`);
  } catch (error) {
    console.error(
      `Could not check who this change credits: ${clean(error.message)}\n` +
        'A check that could not look has not passed. Fix the ref or the fetch depth; do not skip it.',
    );
    process.exit(2);
  }

  const { problems, notes } = review({ event: change.event, pull: change.pull, commits });
  for (const note of notes) console.log(`Note: ${note}`);
  if (problems.length > 0) {
    console.error(explain(problems, { event: change.event, number: change.number, base: change.baseRef }));
    if (process.env.GITHUB_ACTIONS) {
      console.log('::error title=Credits someone other than the owner::Open this step to read what was found and how to fix it.');
    }
    process.exit(1);
  }
  console.log(`OK: ${commits.length} commit(s) read, and nothing credits anyone but the owner.`);
}

if (import.meta.main) {
  main();
}
