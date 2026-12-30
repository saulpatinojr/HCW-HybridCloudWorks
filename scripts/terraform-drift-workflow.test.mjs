/**
 * terraform-drift.yml, the daily drift check (INF-02): its shape, and its
 * two shell steps run for real.
 *
 * The script the workflow runs has its own tests
 * (check-terraform-drift.test.mjs), and so has the issue script
 * (sync-issue.test.mjs). What is held here is the half that lives in the
 * workflow:
 *
 *   - which job may do what: the job with the HCP Terraform token can only
 *     read the repository, and the job that writes the issue holds no secret;
 *   - what each exit of the script turns into: 0 closes the issue, 1 opens
 *     or rewrites it, and anything else touches no issue at all;
 *   - that the text written into the issue is fixed words and links, never
 *     the report;
 *   - that the summary and the issue speak of both kinds of finding line
 *     (UNEXPECTED and MISSING) and say that no value is printed.
 *
 * The steps' shell is taken out of the workflow and run with `bash -e`, as a
 * runner does, with a stand-in `node` first on the path. The stand-in
 * records its arguments, prints the lines the test gives it and exits with
 * the code the test sets, so no test here starts the real scripts.
 *
 * Needs bash. Where it is missing the run tests are skipped and say so in
 * their name; on GitHub Actions a test fails instead.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, parseJobs } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = readFileSync(join(REPO, '.github', 'workflows', 'terraform-drift.yml'), 'utf8').replace(/\r\n/g, '\n');
const JOBS = parseJobs(TEXT);
const PLAN = JOBS.find((job) => job.key === 'plan');
const ISSUE = JOBS.find((job) => job.key === 'issue');
const DRIFT_STEP = 'Ask for a plan-only run of main and check it';
const ISSUE_STEP = 'Open, update or close the drift issue';
const TITLE = 'Terraform drift: the daily plan of hcw-azure holds a change the code does not expect';
const drift = PLAN?.steps.find((s) => s.name === DRIFT_STEP);
const issue = ISSUE?.steps.find((s) => s.name === ISSUE_STEP);
const report = PLAN?.steps.find((s) => s.name === 'Report');

/** The `<name>: write` grants of one job, as the file has them. */
const writeGrants = (job) => job.lines.filter((l) => /^\s+[\w-]+:\s*write\b/.test(l)).map((l) => l.trim());
/** One job's text without its comment lines. */
const code = (job) => job.lines.filter((l) => !l.trim().startsWith('#')).join('\n');

describe('terraform-drift.yml: when it runs', () => {
  it('runs once a day, off the hour, and by hand', () => {
    expect(TEXT).toMatch(/\n {4}- cron: '23 8 \* \* \*'\n {2}workflow_dispatch:\n/);
  });

  it('is never started by a pull request or a push, so unmerged code cannot reach the token', () => {
    const triggers = TEXT.slice(TEXT.indexOf('\non:\n'), TEXT.indexOf('\npermissions:'));
    expect(triggers).not.toMatch(/pull_request|push:|workflow_run|issue_comment/);
  });

  it('never runs two at once, and never cancels one that is waiting for its plan', () => {
    expect(TEXT).toMatch(/\nconcurrency:\n {2}group: terraform-drift\n {2}cancel-in-progress: false\n/);
  });
});

describe('terraform-drift.yml: which job may do what', () => {
  it('grants nothing at the top of the file', () => {
    expect(TEXT).toMatch(/\npermissions: \{\}\n/);
  });

  it('has the two jobs, and only those', () => {
    expect(JOBS.map((job) => job.key)).toEqual(['plan', 'issue']);
  });

  it('the plan job holds the token, in the automation environment, and can write nothing on GitHub', () => {
    expect(code(PLAN)).toContain('environment: automation');
    expect(writeGrants(PLAN)).toEqual([]);
    expect(code(PLAN)).toContain('contents: read');
    expect(code(PLAN).match(/secrets\.[A-Z_]+/g)).toEqual(['secrets.TFC_TOKEN', 'secrets.TFC_TOKEN']);
  });

  it('signs in to no cloud: no OIDC token and no login action', () => {
    expect(TEXT.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')).not.toMatch(/id-token|azure\/login|ARM_|AZURE_/);
  });

  it('the issue job writes issues and nothing else, and reads no secret', () => {
    expect(writeGrants(ISSUE)).toEqual(['issues: write # open, rewrite or close the one drift issue']);
    expect(code(ISSUE)).not.toMatch(/secrets\.|environment:/);
  });

  it('the issue job runs only on main, and only for a verdict: exit 0 or exit 1', () => {
    expect(code(ISSUE)).toContain(
      "if: ${{ !cancelled() && github.ref == 'refs/heads/main' && (needs.plan.outputs.code == '0' || needs.plan.outputs.code == '1') }}"
    );
  });

  it('takes every value through env:, never an expression in the shell', () => {
    for (const step of [...PLAN.steps, ...ISSUE.steps]) {
      expect(String(step.run ?? '').includes('${{'), step.name).toBe(false);
    }
  });

  it('pins every action to a full commit and keeps no git credential in the checkout', () => {
    const uses = TEXT.split('\n').filter((l) => /^\s+uses:/.test(l));
    expect(uses.length).toBe(4);
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d/);
    expect(TEXT.match(/persist-credentials: false/g)).toHaveLength(2);
  });

  it('installs no package into the job that holds the token', () => {
    expect(code(PLAN)).not.toMatch(/npm (ci|install)|npx /);
  });
});

describe('terraform-drift.yml: the order of the plan job', () => {
  it('asks whether the token is set before anything is run, and reports last', () => {
    expect(PLAN.steps.map((s) => s.name)).toEqual(['Checkout', 'Is the token set?', 'Set up Node.js', DRIFT_STEP, 'Report']);
  });

  it('hands the exit and the run id to the issue job, and nothing else', () => {
    expect(code(PLAN)).toMatch(/outputs:\n\s+code: \$\{\{ steps\.drift\.outputs\.code \}\}\n\s+run_id: \$\{\{ steps\.drift\.outputs\.run_id \}\}\n\s+steps:/);
  });
});

const TOOLS = findBashTools();
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('terraform-drift.yml steps: bash is there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash is present, so the tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`terraform-drift.yml steps: run with bash -e${SKIPPED}`, () => {
  const RUN_URL = 'https://github.com/example-owner/example-repo/actions/runs/1';
  const REPO_NAME = 'example-owner/example-repo';
  const RUN_ID = 'run-Drift00000000001';
  let work;
  let bin;
  let runs = 0;

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'terraform-drift-')));
    bin = `${work}/bin`;
    mkdirSync(bin);
    // A stand-in for node: records its arguments on one line joined by `|`,
    // prints the file the test names, and exits with the code the test set.
    writeFileSync(
      `${bin}/node`,
      ['#!/usr/bin/env bash', '(IFS="|"; printf "%s\\n" "$*") >> "$NODE_LOG"', 'cat "$FAKE_NODE_PRINTS"', 'exit "${FAKE_NODE_EXIT:-0}"', ''].join('\n'),
      { mode: 0o755 }
    );
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** Runs one step's shell and returns its exit, its outputs, each `node` call and the issue text it wrote. */
  function runStep(step, env, { nodeExit = 0, prints = '' } = {}) {
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    for (const name of ['node.log', 'output.txt', 'summary.md']) writeFileSync(`${dir}/${name}`, '');
    writeFileSync(`${dir}/prints.txt`, prints);
    writeFileSync(`${dir}/terraform-drift.txt`, 'run     : run-Drift00000000001\nthe checker\'s report\n');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], {
      cwd: REPO,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: `${dir}/output.txt`,
        GITHUB_STEP_SUMMARY: `${dir}/summary.md`,
        NODE_LOG: `${dir}/node.log`,
        FAKE_NODE_PRINTS: `${dir}/prints.txt`,
        FAKE_NODE_EXIT: String(nodeExit),
        ...env,
      },
      encoding: 'utf8',
    });
    const lines = (name) => readFileSync(`${dir}/${name}`, 'utf8').split('\n').filter(Boolean);
    return {
      status: result.status,
      stderr: result.stderr,
      outputs: lines('output.txt'),
      calls: lines('node.log').map((line) => line.split('|')),
      body: existsSync(`${dir}/issue.md`) ? readFileSync(`${dir}/issue.md`, 'utf8') : '',
      summary: readFileSync(`${dir}/summary.md`, 'utf8'),
      stdout: result.stdout,
      dir,
    };
  }

  const runDrift = (nodeExit, prints = `workspace : hcw/hcw-azure\ndrift-run : ${RUN_ID}\n`) =>
    runStep(drift, { TFC_TOKEN: 'made-up-token' }, { nodeExit, prints });
  const runIssue = (exit, driftRun = RUN_ID) =>
    runStep(issue, { GH_TOKEN: 'not-a-real-token', REPO: REPO_NAME, RUN_URL, CODE: String(exit), DRIFT_RUN: driftRun });

  const runReport = (exit) => runStep(report, { CODE: String(exit), GITHUB_REF: 'refs/heads/main', GITHUB_SHA: '0'.repeat(40) });

  it.each([
    [0, 0, '**No drift.**'],
    [1, 1, '**The plan is not what the code expects.**'],
    [2, 1, '**Could not tell.**'],
    ['', 1, '**Could not tell.**'],
  ])('the report for code "%s" ends the step with %s and says %s', (exit, status, words) => {
    const got = runReport(exit);
    expect(got.status, got.stderr).toBe(status);
    expect(got.summary).toContain(words);
    expect(got.summary).toContain("the checker's report");
  });

  it('a finding is explained as either kind of line, and says the values are not printed', () => {
    const { summary, stdout } = runReport(1);
    expect(summary).toMatch(/a line marked UNEXPECTED names a change nobody expected, and a line marked MISSING names a change that is in every plan and is absent/);
    expect(summary).toContain('the values are not printed here and are in the run in HCP Terraform');
    expect(stdout).toContain('::error::The daily plan of hcw-azure is not what the code expects: it holds an unexpected change or lacks an expected one.');
  });

  it('every report says why the checker\'s "You chose this run yourself" note is there', () => {
    for (const exit of [0, 1, 2]) expect(runReport(exit).summary).toContain('That note is expected here every day');
  });

  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
    [7, 2],
    [137, 2],
  ])('the script ending with %s is passed on as code %s, and the step itself goes on', (nodeExit, code) => {
    const got = runDrift(nodeExit);
    expect(got.status, got.stderr).toBe(0);
    expect(got.outputs).toEqual([`code=${code}`, `run_id=${RUN_ID}`]);
    expect(got.calls).toEqual([['scripts/check-terraform-drift.mjs']]);
  });

  it.each([
    ['no run was created', 'workspace : hcw/hcw-azure\nCould not tell: HCP Terraform answered 500\n'],
    ['the line holds more than a run id', 'drift-run : run-Drift00000000001; echo x\n'],
    ['the id is not at the start of its line', 'see drift-run : run-Drift00000000001\n'],
  ])('passes on an empty run id when %s', (_what, prints) => {
    expect(runDrift(2, prints).outputs).toEqual(['code=2', 'run_id=']);
  });

  it('no drift (0): one call that closes the issue by label and exact title, naming the run, and no text is written', () => {
    const got = runIssue(0);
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
        TITLE,
        '--close-comment',
        `No drift any more: run ${RUN_URL} planned main against what is deployed and found only the expected and declared changes.`,
      ],
    ]);
    expect(got.body).toBe('');
  });

  it('a surprise in the plan (1): one call that opens the issue or replaces its text, never a daily comment', () => {
    const got = runIssue(1);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      ['scripts/sync-issue.mjs', '--repo', REPO_NAME, '--state', 'open', '--label', 'Platform', '--title', TITLE, '--update', 'body', '--body-file', `${got.dir}/issue.md`],
    ]);
  });

  it('the issue text links the run and the plan, says both causes, and holds none of the report', () => {
    const { body } = runIssue(1);
    expect(body).toContain(`by run ${RUN_URL}`);
    expect(body).toContain(`https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs/${RUN_ID}.`);
    expect(body).toContain('**A resource was changed by hand**');
    expect(body).toContain('**A change merged and is not applied yet**');
    expect(body).toContain('Nothing is applied or changed by this check.');
    expect(body).toContain('a line marked UNEXPECTED is a change nobody expected, and a line marked MISSING is a change that is in every plan and is absent');
    expect(body).toContain('No value is printed there.');
    expect(body).toContain('That is this same finding reported a second time, not a broken workflow');
    expect(issue.run).not.toMatch(/terraform-drift\.txt|GITHUB_STEP_SUMMARY/);
  });

  it.each([['', 'no run id'], ['run-abc/../../x', 'a run id with other characters'], ['latest', 'a word that is not a run id']])(
    'links the list of runs, not a made-up address, for "%s" (%s)',
    (driftRun) => {
      const { body } = runIssue(1, driftRun);
      expect(body).toContain('(sign-in needed): https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs. It is a plan-only run');
    }
  );
});
