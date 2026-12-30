/**
 * The two issue steps of checks-weekly.yml, run for real: the drill job's
 * (#1681) and the catalogue job's (#818).
 *
 * Each step decides one thing in shell, whether the check found something,
 * and hands the rest to scripts/sync-issue.mjs: finding the issue, opening
 * it, updating it and closing it. That script's own cases are in
 * sync-issue.test.mjs. What is held here is the half that stayed in the
 * workflow: which state each exit turns into, the arguments each job passes
 * (they are what makes the two issues behave differently), and the text the
 * drill step writes for the issue.
 *
 * Until the four Monday workflows became one, the drill step did all of it
 * in shell and this file (then check-drill-age-steps.test.mjs) ran that
 * shell against a stand-in `gh`. The words a reader of either issue sees are
 * the same as before, and the tests below hold them.
 *
 * The step's shell is taken out of the workflow and run with `bash -e`, as a
 * runner does, with a stand-in `node` first on the path that records the
 * arguments it was started with. So no test here starts the real script or
 * `gh`.
 *
 * Needs bash. Where it is missing the run tests are skipped and say so in
 * their name; on GitHub Actions a test fails instead, so they cannot be
 * skipped there by accident.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, parseJobs } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW = join(REPO, '.github', 'workflows', 'checks-weekly.yml');
const TEXT = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
const JOBS = parseJobs(TEXT);

const DRILL_JOB = JOBS.find((job) => job.key === 'drill-age');
const DRILL_STEP = 'Open, update or close the drill issue';
const DRILL_TITLE = 'Cosmos restore drill overdue: no drill recorded in the last 100 days';
const drill = DRILL_JOB?.steps.find((s) => s.name === DRILL_STEP);

const CATALOGUE_JOB = JOBS.find((job) => job.key === 'catalogue-due');
const CATALOGUE_STEP = 'Open, refresh or close the catalogue-due issue';
const CATALOGUE_TITLE = '[Task]: Catalogue rows go stale within 21 days — re-verify before CI breaks';
const catalogue = CATALOGUE_JOB?.steps.find((s) => s.name === CATALOGUE_STEP);

// Only a run of main may touch an issue: a run started by hand on another
// branch reads that branch's files, and its code must not share a step with
// the token that can write.
const ON_MAIN = "github.ref == 'refs/heads/main'";
const NOTE_STEP = 'Say that the issue is only kept on main';

/** The `<name>: write` grants of one job, as the file has them. */
const writeGrants = (job) => job.lines.filter((l) => /^\s+[\w-]+:\s*write\b/.test(l)).map((l) => l.trim());

describe('checks-weekly.yml drill issue (#1681): its shape', () => {
  it('has the step, after the drill is read and before the run is failed', () => {
    expect(drill?.run, `no step named "${DRILL_STEP}"`).toBeDefined();
    const names = DRILL_JOB.steps.map((s) => s.name);
    expect(names.slice(-4)).toEqual(['Read the Drills table', DRILL_STEP, NOTE_STEP, 'Fail the run while the drill is overdue or unreadable']);
  });

  it('runs on every exit, so a current drill can close the issue, and only on a run of main', () => {
    expect(drill.if).toBe(ON_MAIN);
    expect(drill.env.DRILL_EXIT).toBe('${{ steps.drill.outputs.exit }}');
  });

  it('takes every value through env:, never an expression in the shell', () => {
    expect(drill.run.includes('${{'), 'an expression inside run: is the template-injection shape').toBe(false);
    expect(drill.shell).toBeUndefined();
  });

  it('keys the issue on one fixed title and the Platform label, never on search', () => {
    expect(drill.run).toContain(`title="${DRILL_TITLE}"`);
    expect(drill.run).toContain('label="Platform"');
    expect(drill.run).not.toContain('--search');
    expect(drill.run, 'the label is shared, so the issue must be found by its exact title (the default)').not.toContain('--match');
  });

  it('grants issues: write to its one job, and nothing at the top of the file', () => {
    expect(TEXT).toMatch(/\npermissions: \{\}\n/);
    expect(writeGrants(DRILL_JOB)).toEqual(['issues: write # open, comment on or close the one drill-overdue issue (#1681)']);
  });
});

describe('checks-weekly.yml catalogue issue (#818): its shape', () => {
  it('has the step, last, after the rows due are listed', () => {
    expect(catalogue?.run, `no step named "${CATALOGUE_STEP}"`).toBeDefined();
    const names = CATALOGUE_JOB.steps.map((s) => s.name);
    expect(names.slice(-3)).toEqual(['List the rows due within 21 days', CATALOGUE_STEP, NOTE_STEP]);
  });

  it('runs every week, only on a run of main, and reads the count the step before it wrote', () => {
    expect(catalogue.if).toBe(ON_MAIN);
    expect(catalogue.env.COUNT).toBe('${{ steps.due.outputs.count }}');
  });

  it('takes every value through env:, never an expression in the shell', () => {
    expect(catalogue.run.includes('${{'), 'an expression inside run: is the template-injection shape').toBe(false);
    expect(catalogue.shell).toBeUndefined();
  });

  it('grants issues: write to its one job, and no other write', () => {
    expect(writeGrants(CATALOGUE_JOB)).toEqual(['issues: write # open, refresh or close the one catalogue-due issue']);
  });
});

describe('checks-weekly.yml: a run of another branch checks, reports, and leaves the issue alone', () => {
  const ISSUE_JOBS = [
    ['drill-age', DRILL_JOB, DRILL_STEP, 'drill'],
    ['catalogue-due', CATALOGUE_JOB, CATALOGUE_STEP, 'catalogue-due'],
  ];

  it.each(ISSUE_JOBS)('%s: the issue step is the only step given the token, and it runs only on main', (_key, job, name) => {
    const holders = job.steps.filter((s) => JSON.stringify(s.env ?? {}).includes('github.token')).map((s) => s.name);
    expect(holders).toEqual([name]);
    expect(job.steps.find((s) => s.name === name).if).toBe(ON_MAIN);
  });

  it.each(ISSUE_JOBS)('%s: on any other branch a step says in the summary that the issue is only kept on main', (_key, job, _name, issue) => {
    const note = job.steps.find((s) => s.name === NOTE_STEP);
    expect(note.if).toBe("github.ref != 'refs/heads/main'");
    expect(note.env ?? {}).toEqual({});
    expect(note.run).toContain(`so the ${issue} issue was not opened, updated or closed`);
    expect(note.run).toContain('>> "$GITHUB_STEP_SUMMARY"');
    expect(note.run.includes('${{')).toBe(false);
  });

  it.each(ISSUE_JOBS)('%s: the check itself has no such condition, so it still runs on that branch', (_key, job, name) => {
    const others = job.steps.filter((s) => s.name !== name && s.name !== NOTE_STEP);
    expect(others.filter((s) => String(s.if ?? '').includes('github.ref'))).toEqual([]);
  });
});

describe('checks-weekly.yml: only the two jobs that keep an issue may write one', () => {
  it('no other job holds issues: write, or calls the issue script', () => {
    const holders = JOBS.filter((job) => writeGrants(job).some((grant) => grant.startsWith('issues:'))).map((job) => job.key);
    expect(holders).toEqual(['drill-age', 'catalogue-due']);
    const callers = JOBS.filter((job) => job.steps.some((s) => String(s.run ?? '').includes('scripts/sync-issue.mjs'))).map((job) => job.key);
    expect(callers).toEqual(['drill-age', 'catalogue-due']);
  });
});

const TOOLS = findBashTools();
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('checks-weekly.yml issue steps: bash is there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash is present, so the tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`checks-weekly.yml issue steps: run with bash -e${SKIPPED}`, () => {
  const RUN_URL = 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/1';
  const REPO_NAME = 'saulpatinojr/HCW-HybridCloudWorks';
  const SUMMARY = '## Cosmos restore drill age\n\nLast drill: 2026-07-01, 133 day(s) ago, more than the 100 allowed. The next one is overdue.\n';
  let work;
  let bin;
  let runs = 0;

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'weekly-issue-')));
    bin = `${work}/bin`;
    mkdirSync(bin);
    // A stand-in for node: it records the arguments it was started with, one
    // line joined by `|`, and exits with the code the test set.
    writeFileSync(`${bin}/node`, ['#!/usr/bin/env bash', '(IFS="|"; printf "%s\\n" "$*") >> "$NODE_LOG"', 'exit "${FAKE_NODE_EXIT:-0}"', ''].join('\n'), {
      mode: 0o755,
    });
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** Runs one step's shell with its env, and returns each `node` call as a list of arguments. */
  function runStep(step, env, { nodeExit = 0 } = {}) {
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    writeFileSync(`${dir}/drill.md`, SUMMARY);
    writeFileSync(`${dir}/catalogue-due.md`, 'This week’s list.\n');
    writeFileSync(`${dir}/node.log`, '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], {
      cwd: REPO,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        NODE_LOG: `${dir}/node.log`,
        FAKE_NODE_EXIT: String(nodeExit),
        GH_TOKEN: 'not-a-real-token',
        GITHUB_REPOSITORY: REPO_NAME,
        RUN_URL,
        ...env,
      },
      encoding: 'utf8',
    });
    const calls = readFileSync(`${dir}/node.log`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('|'));
    const body = existsSync(`${dir}/issue.md`) ? readFileSync(`${dir}/issue.md`, 'utf8') : '';
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, body, dir };
  }

  const runDrill = (exit, options) => runStep(drill, { REPO: REPO_NAME, DRILL_EXIT: String(exit) }, options);
  const runCatalogue = (count, options) => runStep(catalogue, { COUNT: String(count) }, options);

  it('drill overdue (exit 1): one call that reports, by label and exact title, as a comment, with the summary and the run in the text', () => {
    const got = runDrill(1);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      ['scripts/sync-issue.mjs', '--repo', REPO_NAME, '--state', 'open', '--label', 'Platform', '--title', DRILL_TITLE, '--update', 'comment', '--body-file', `${got.dir}/issue.md`],
    ]);
    expect(got.body).toContain(`Weekly check, run ${RUN_URL}, `);
    expect(got.body).toContain('133 day(s) ago');
    expect(got.body).toContain('**Owner step:**');
  });

  it('an unreadable table (exit 2) reports, with the words that say so, and never closes', () => {
    const got = runDrill(2);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toHaveLength(1);
    expect(got.calls[0]).toContain('open');
    expect(got.calls[0]).not.toContain('closed');
    expect(got.body).toContain('**The table could not be read**');
    expect(got.body).not.toContain('**Owner step:**');
  });

  it('a missing exit output is reported, not taken as a current drill', () => {
    const got = runDrill('');
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toHaveLength(1);
    expect(got.calls[0].slice(3, 5)).toEqual(['--state', 'open']);
  });

  it('a current drill (exit 0): one call that closes, on main only, with a comment naming the run, and no text file is written', () => {
    const got = runDrill(0);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      [
        'scripts/sync-issue.mjs',
        '--repo',
        REPO_NAME,
        '--state',
        'closed',
        '--label',
        'Platform',
        '--title',
        DRILL_TITLE,
        '--close-only-on-ref',
        'refs/heads/main',
        '--close-comment',
        `Drill current again: run ${RUN_URL} found a restore drill in the Drills table of docs/runbooks/cosmos-restore.md within the last 100 days.`,
      ],
    ]);
    expect(got.body).toBe('');
  });

  it('the drill step fails when the issue script does, on either path', () => {
    expect(runDrill(0, { nodeExit: 1 }).status).not.toBe(0);
    expect(runDrill(1, { nodeExit: 1 }).status).not.toBe(0);
  });

  it('catalogue rows due: one call that reports, by the label alone, replacing the issue text with this week’s list', () => {
    const got = runCatalogue(3);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      [
        'scripts/sync-issue.mjs',
        '--repo',
        REPO_NAME,
        '--state',
        'open',
        '--label',
        'catalogue-due',
        '--match',
        'label',
        '--title',
        CATALOGUE_TITLE,
        '--update',
        'body',
        '--body-file',
        `${got.dir}/catalogue-due.md`,
      ],
    ]);
  });

  it('nothing due: one call that closes, on any branch, with the comment naming the run', () => {
    const got = runCatalogue(0);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      [
        'scripts/sync-issue.mjs',
        '--repo',
        REPO_NAME,
        '--state',
        'closed',
        '--label',
        'catalogue-due',
        '--match',
        'label',
        '--title',
        CATALOGUE_TITLE,
        '--close-comment',
        `Nothing is due in the next 21 days any more, so this closes. Checked by ${RUN_URL}.`,
      ],
    ]);
    expect(got.calls[0]).not.toContain('--close-only-on-ref');
  });

  it('the catalogue step fails when the issue script does, on either path', () => {
    expect(runCatalogue(0, { nodeExit: 1 }).status).not.toBe(0);
    expect(runCatalogue(2, { nodeExit: 1 }).status).not.toBe(0);
  });
});
