/**
 * What starts `claude.yml` (the `@claude` mention workflow), read from the file.
 *
 * #1946: the workflow used to start on `pull_request_review` and
 * `pull_request_review_comment` as well. Every Copilot review started both,
 * and GitHub holds a run that Copilot starts until a person approves it
 * (https://github.blog/changelog/2025-04-15-upcoming-breaking-changes-and-releases-for-github-actions/).
 * The hold comes before any job, so the job's `if:` could not prevent it: each
 * review left a held run per line comment and a red "failure" run with no
 * jobs. No review had ever asked for `@claude`, so the two triggers were
 * removed. `@claude` still works in an issue and in any comment on an issue or
 * on a pull request's conversation tab (both are `issue_comment`).
 *
 * This test fails if either review trigger comes back. If one is really
 * needed again, read the header of claude.yml first: the red runs will return
 * with it.
 *
 * #1950: the author check is read from the shape of the `if:`, not from where
 * its lines break. The condition is split at every `||` that is outside all
 * brackets and quotes, however deep a branch is nested, and each piece must be
 * an `&&` chain that names its event and asks who wrote it. The workflow must
 * also hold no job but `claude`, because a second job would have its own `if:`
 * that nothing here reads. The last two tests feed the checks the two edits
 * that the old line-break split let through, so a check that stops working
 * fails here too.
 *
 * The last part holds the job's Node.js to the server's: the job works on
 * `functions/`, and on the runner's own Node 24 seven of its network tests
 * failed for that reason alone, which can hide a real failure.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = readFileSync(join(REPO, '.github', 'workflows', 'claude.yml'), 'utf8').replace(/\r\n/g, '\n');
const WORKFLOW = parseYaml(TEXT);
const JOB_IF = WORKFLOW.jobs.claude.if;
const gate = (subject) =>
  `contains(fromJSON('["OWNER", "MEMBER", "COLLABORATOR"]'), github.event.${subject}.author_association)`;
const STEPS = WORKFLOW.jobs.claude.steps;
const stepUsing = (action) => STEPS.findIndex((step) => step.uses?.startsWith(`${action}@`));
// Which payload object holds the author for each event.
const AUTHOR_OF = { issue_comment: 'comment', issues: 'issue' };

// Split `expr` at each `op` (`||` or `&&`) that sits outside every bracket and
// every quoted string, so a `||` in the middle of a line counts the same as one
// at the end of it.
function splitTopLevel(expr, op) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === ']') {
      depth -= 1;
      if (depth < 0) throw new Error(`unbalanced brackets in: ${expr}`);
    } else if (depth === 0 && expr.startsWith(op, i)) {
      parts.push(expr.slice(start, i));
      start = i + op.length;
      i += op.length - 1;
    }
  }
  if (depth !== 0 || quote) throw new Error(`unbalanced brackets or quotes in: ${expr}`);
  parts.push(expr.slice(start));
  return parts.map((part) => part.trim());
}

// Drop brackets that wrap the whole expression, `((a && b))` to `a && b`,
// but not the two separate pairs of `(a) && (b)`.
function unwrap(expr) {
  let text = expr.trim();
  while (text.startsWith('(') && closingBracket(text) === text.length - 1) text = text.slice(1, -1).trim();
  return text;
}

// Where the bracket that opens `text` is closed, skipping quoted strings.
function closingBracket(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Every way the condition can be true, as the `&&` chains it is made of.
// A `||` at the top of a branch, even inside its outer brackets, makes more branches.
function branchesOf(expr) {
  const pieces = splitTopLevel(unwrap(expr), '||');
  if (pieces.length > 1) return pieces.flatMap(branchesOf);
  return [splitTopLevel(unwrap(expr), '&&').map((term) => unwrap(term).replace(/\s+/g, ' '))];
}

// Each branch that does not name a known event, or does not ask who wrote it.
function uncheckedBranches(expr) {
  return branchesOf(expr)
    .map((terms) => {
      const event = terms.map((term) => term.match(/^github\.event_name == '([a-z_]+)'$/)?.[1]).find(Boolean);
      const checked = event in AUTHOR_OF && terms.includes(gate(AUTHOR_OF[event]));
      return { event, branch: terms.join(' && '), checked };
    })
    .filter((result) => !result.checked);
}

// Every job but `claude`: each would have an `if:` this file does not read.
const otherJobs = (workflow) => Object.keys(workflow.jobs ?? {}).filter((name) => name !== 'claude');

const BRANCHES = branchesOf(JOB_IF);

describe('claude.yml: what starts it (#1946)', () => {
  it('starts only on a new comment and on an issue opened or assigned', () => {
    expect(WORKFLOW.on).toEqual({
      issue_comment: { types: ['created'] },
      issues: { types: ['opened', 'assigned'] },
    });
  });

  it('has no review trigger, so a Copilot review starts no held or failed run', () => {
    expect(Object.keys(WORKFLOW.on)).not.toContain('pull_request_review');
    expect(Object.keys(WORKFLOW.on)).not.toContain('pull_request_review_comment');
    // The job condition names no event the workflow no longer receives.
    expect(JOB_IF).not.toMatch(/pull_request_review/);
  });

  it('still answers @claude in a comment, from the owner, a member or a collaborator only', () => {
    // issue_comment covers comments on issues and on a pull request's conversation tab.
    expect(JOB_IF).toContain("github.event_name == 'issue_comment' && contains(github.event.comment.body, '@claude')");
    expect(JOB_IF).toContain(gate('comment'));
    expect(JOB_IF).toContain(gate('issue'));
  });

  it('checks who wrote it on every way in, not just on one of them', () => {
    // A branch without the author check would let any commenter start the job,
    // and the job holds CLAUDE_CODE_OAUTH_TOKEN.
    expect(BRANCHES.length).toBeGreaterThan(0);
    expect(uncheckedBranches(JOB_IF)).toEqual([]);
    const events = BRANCHES.map((terms) => terms.map((t) => t.match(/^github\.event_name == '([a-z_]+)'$/)?.[1]).find(Boolean));
    expect(events.sort()).toEqual(Object.keys(AUTHOR_OF).sort());
  });

  it('has no job but claude, so no second job can skip the author check (#1950)', () => {
    expect(Object.keys(WORKFLOW.jobs)).toContain('claude');
    expect(otherJobs(WORKFLOW)).toEqual([]);
  });

  it('catches a condition without the author check joined by || in the middle of a line (#1950)', () => {
    // The edit the old split (at a `||` that ends a line) let through: a
    // condition added inside the checked comment branch, on the same line.
    const midLine = JOB_IF.replace(
      "contains(github.event.comment.body, '@claude') &&",
      "contains(github.event.comment.body, '@claude') || github.event_name == 'issue_comment' &&",
    );
    expect(midLine).not.toBe(JOB_IF);
    expect(uncheckedBranches(midLine)).toHaveLength(1);
    // And a whole extra branch on the same line as a checked one.
    const extraBranch = JOB_IF.replace(
      'github.event.comment.author_association)) ||',
      "github.event.comment.author_association)) || (github.event_name == 'issues') ||",
    );
    expect(extraBranch).not.toBe(JOB_IF);
    expect(uncheckedBranches(extraBranch)).toHaveLength(1);
    // A bare `|| true` inside a branch's brackets.
    expect(uncheckedBranches(JOB_IF.replace('author_association))', 'author_association) || true)'))).toHaveLength(1);
  });

  it('catches a second job, the edit that reading only jobs.claude let through (#1950)', () => {
    const secondJob = parseYaml(
      TEXT.replace(/\njobs:\n/, "\njobs:\n  other:\n    if: github.event_name == 'issue_comment'\n    runs-on: ubuntu-26.04\n    steps:\n      - run: echo hi\n"),
    );
    expect(otherJobs(secondJob)).toEqual(['other']);
  });

  it('never uses pull_request_target', () => {
    // pull_request_target runs with a token that can write, on code from a fork.
    expect(TEXT.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n')).not.toContain('pull_request_target');
  });
});

describe('claude.yml: the Node.js it runs on', () => {
  const setup = STEPS[stepUsing('actions/setup-node')];

  it('sets Node.js up after the checkout and before Claude starts, every time', () => {
    const order = ['actions/checkout', 'actions/setup-node', 'anthropics/claude-code-action'].map(stepUsing);
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(STEPS.filter((step) => step.uses?.startsWith('actions/setup-node@'))).toHaveLength(1);
    expect(setup).not.toHaveProperty('if');
    // A failed set-up that is passed over would leave the runner's own Node.js in use.
    expect(setup).not.toHaveProperty('continue-on-error');
  });

  it('uses the Node.js line that functions/package.json asks for', () => {
    const { engines } = JSON.parse(readFileSync(join(REPO, 'functions', 'package.json'), 'utf8'));
    const serverLine = engines.node.match(/^\^(\d+)\./)?.[1];
    expect(serverLine, `cannot read a line from engines.node "${engines.node}"`).toBeDefined();
    expect(setup.with['node-version']).toBe(serverLine);
  });

  it('keeps no package cache, because a comment can start this job', () => {
    // setup-node caches by itself when a package.json in the root names npm.
    expect(setup.with['package-manager-cache']).toBe(false);
    expect(setup.with).not.toHaveProperty('cache');
    expect(STEPS.filter((step) => step.uses?.startsWith('actions/cache'))).toEqual([]);
  });
});
