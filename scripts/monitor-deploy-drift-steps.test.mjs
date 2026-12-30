/**
 * The two report steps of monitor-deploy-drift.yml print their report on a red
 * run, not only on a green one.
 *
 * THE DEFECT THIS EXISTS FOR. Both steps captured the script's report with
 * `report=$(node ...)`, read the exit code with `status=$?` on the next line,
 * then echoed the report to the log and the step summary. Neither step sets
 * `shell:`, so GitHub runs it as `bash -e {0}` (the job log prints
 * `shell: /usr/bin/bash -e {0}`), and `set -uo pipefail` does not turn `-e`
 * off. Under `-e` an assignment whose command substitution exits non-zero ends
 * the step on that line. So on exit 1 (drift found) or exit 2 (could not read)
 * the echo never ran, and the log and the summary were blank in exactly the
 * runs an operator opens. Seen on runs 41219040554, 41238281521, 41258066344,
 * 41272679445 and 41325654390 ("Is production behind main?"): each log goes
 * from the env block straight to `Process completed with exit code 1.`
 *
 * The fix is `status=0` then `report=$(...) || status=$?`: a command on the
 * left of `||` is exempt from `-e`. These tests take each step's shell out of
 * the workflow and run it with `bash -e`, the way a runner does, against a
 * stand-in `node` that prints a report and exits 0, 1 or 2. Reading the text
 * alone would not have caught this, because the old text looked correct.
 *
 * Needs bash on the path. Where it is missing (Windows without Git Bash) the
 * shell tests are skipped and say so in their name; on GitHub Actions a test
 * fails instead, so they cannot be skipped there by accident.
 *
 * SINCE #1661 THE HEALTH STEP HANDS ITS EXIT CODE ON instead of exiting with
 * it. It writes `exit=<code>` to its outputs and the report to a file, and
 * passes; the step after it opens, comments on or closes the one
 * workflow-health issue, and the last step fails the job on a non-zero code.
 * So the health step's runs below expect the step to pass and the code to be
 * in its outputs, and the issue and fail steps are run too. Since 2026-12-30
 * the issue step hands the issue to scripts/sync-issue.mjs, so its runs use
 * a stand-in `node` that records the arguments the script was started with.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, parseJobs } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW = join(REPO, '.github', 'workflows', 'monitor-deploy-drift.yml');
const JOBS = parseJobs(readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n'));

// [job key, step name, the script the step runs, whether stderr is part of the
// report, whether the step hands the exit code on as an output (#1661)]
const STEPS = [
  ['check', 'Measure the drift', 'scripts/check-deploy-drift.mjs', false, false],
  ['workflows', 'Read the run history', 'scripts/check-workflow-health.mjs', true, true],
];
const ISSUE_STEP = 'Open, update or close the workflow-health issue';
const FAIL_STEP = 'Fail the job while a workflow is broken or failing, or unread';
const ISSUE_TITLE = 'Workflow health: a workflow is broken or keeps failing its scheduled runs';
const stepOf = (jobKey, name) =>
  JOBS.find((job) => job.key === jobKey)?.steps.find((step) => step.name === name);

/** The step's shell without its comment lines, so prose cannot satisfy an assertion. */
const codeLines = (run) =>
  run
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

describe('monitor-deploy-drift.yml report steps: their shape', () => {
  it.each(STEPS)('%s / %s exists, runs its script, and sets no shell of its own', (jobKey, name, script) => {
    const step = stepOf(jobKey, name);
    expect(step?.run, `no step named "${name}" in job ${jobKey}`).toBeDefined();
    expect(step.run).toContain(`node ${script}`);
    // With no `shell:` GitHub uses `bash -e {0}`, which is what the run below
    // reproduces. A `shell:` added later would change that and should bring
    // this test with it.
    expect(step.shell).toBeUndefined();
    expect(step.run.includes('${{'), `${name}: an expression in the shell text would not be expanded by this test`).toBe(false);
  });

  it.each(STEPS)('%s / %s reads the exit code through `||`, never from a bare `status=$?` after the capture', (jobKey, name, script) => {
    const lines = codeLines(stepOf(jobKey, name).run);
    const capture = lines.findIndex((line) => line.includes(`node ${script}`));
    expect(lines[capture]).toMatch(/^report=\$\(node [^)]*\) \|\| status=\$\?$/);
    expect(lines[capture - 1], 'status must start at 0, so a green run exits 0').toBe('status=0');
    expect(lines[capture + 1], 'a bare `status=$?` after the capture is the shape `-e` cuts short').not.toBe('status=$?');
    expect(lines.some((line) => /^set\s+-[a-z]*e/.test(line)), `${name} turns -e on explicitly`).toBe(false);
  });
});

describe('monitor-deploy-drift.yml workflow-health issue (#1661): its shape', () => {
  const job = JOBS.find((j) => j.key === 'workflows');
  const names = job.steps.map((s) => s.name);

  it('reads the history, then handles the issue, then fails the job, in that order and last', () => {
    expect(names.slice(-3)).toEqual(['Read the run history', ISSUE_STEP, FAIL_STEP]);
    expect(stepOf('workflows', 'Read the run history').id).toBe('health');
  });

  it('touches the issue only on a verdict (0 or 1), never when the history could not be read (2)', () => {
    expect(stepOf('workflows', ISSUE_STEP).if).toBe("steps.health.outputs.exit == '0' || steps.health.outputs.exit == '1'");
  });

  it('fails the job on any non-zero code, after the issue step, even if that step failed', () => {
    expect(stepOf('workflows', FAIL_STEP).if).toBe(
      "${{ !cancelled() && steps.health.outcome == 'success' && steps.health.outputs.exit != '0' }}"
    );
  });

  it.each([ISSUE_STEP, FAIL_STEP])('%s takes every value through env:, never an expression in the shell', (name) => {
    const step = stepOf('workflows', name);
    expect(step.run.includes('${{'), `${name}: an expression inside run: is the template-injection shape`).toBe(false);
    expect(step.shell).toBeUndefined();
  });

  it('spells the Actions token one way throughout the file', () => {
    const code = readFileSync(WORKFLOW, 'utf8')
      .split(/\r?\n/)
      .filter((l) => !/^\s*#/.test(l));
    expect(code.some((l) => l.includes('github.token'))).toBe(false);
    expect(stepOf('workflows', ISSUE_STEP).env.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}');
  });

  it('keys the issue on one fixed title', () => {
    expect(stepOf('workflows', ISSUE_STEP).run).toContain(`title="${ISSUE_TITLE}"`);
  });

  it('grants issues: write to the workflows job only, and nothing at the top of the file', () => {
    const text = readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
    expect(text).toMatch(/\npermissions: \{\}\n/);
    const grants = (lines) => lines.filter((l) => /^\s+\w+:\s*write\b/.test(l)).map((l) => l.trim());
    expect(grants(job.lines)).toEqual([
      'issues: write # open, comment on or close the one workflow-health issue (#1661)',
    ]);
    expect(grants(JOBS.find((j) => j.key === 'check').lines)).toEqual([]);
  });
});

const TOOLS = findBashTools();
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('monitor-deploy-drift.yml report steps: bash is there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash is present, so the shell tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`monitor-deploy-drift.yml report steps: run with bash -e${SKIPPED}`, () => {
  let work;
  let bin;
  let runs = 0;

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'drift-steps-')));
    bin = `${work}/bin`;
    mkdirSync(bin);
    // A stand-in for node: a report on stdout, a line on stderr, then the exit
    // code it is told. The real scripts write their exit-2 refusals to stderr.
    writeFileSync(
      `${bin}/node`,
      '#!/usr/bin/env bash\nprintf "## Report from %s\\n| row | cell |\\n" "$1"\nprintf "stderr line from %s\\n" "$1" >&2\nexit "$FAKE_EXIT"\n',
      { mode: 0o755 }
    );
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** Runs one step's shell the way a runner does (`bash -e`), with the stand-in node exiting `code`. */
  function run(jobKey, name, code) {
    const step = stepOf(jobKey, name);
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    const summary = `${dir}/summary.md`;
    writeFileSync(summary, '');
    writeFileSync(`${dir}/output.txt`, '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], {
      cwd: REPO,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        FAKE_EXIT: String(code),
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_OUTPUT: `${dir}/output.txt`,
        RUNNER_TEMP: dir,
      },
      encoding: 'utf8',
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      summary: readFileSync(summary, 'utf8'),
      output: readFileSync(`${dir}/output.txt`, 'utf8'),
      dir,
    };
  }

  const CASES = STEPS.flatMap(([jobKey, name, script, withStderr, handsOn]) =>
    [0, 1, 2].map((code) => [jobKey, name, code, script, withStderr, handsOn])
  );

  it.each(CASES)('%s / %s, script exits %i: the report reaches the log and the summary, and the code is not lost', (jobKey, name, code, script, withStderr, handsOn) => {
    const result = run(jobKey, name, code);
    const report = `## Report from ${script}`;
    if (handsOn) {
      // The health step passes and hands the code to the two steps after it,
      // with the report in a file for the issue (#1661).
      expect(result.status, result.stderr).toBe(0);
      expect(result.output).toBe(`exit=${code}\n`);
      expect(readFileSync(`${result.dir}/health.md`, 'utf8')).toContain(report);
    } else {
      expect(result.status, result.stderr).toBe(code);
    }
    expect(result.stdout, 'the log is blank: the capture was cut short').toContain(report);
    expect(result.summary, 'the step summary is blank: the capture was cut short').toContain(report);
    expect(result.summary).toContain('| row | cell |');
    // The health step redirects stderr into the report (its exit-2 refusals
    // are written there); the drift step does not, and its stderr stays in the
    // log on its own.
    if (withStderr) expect(result.summary).toContain(`stderr line from ${script}`);
    else expect(result.summary).not.toContain(`stderr line from ${script}`);
  });

  it('the old shape really did print nothing, so the test above can tell the two apart', () => {
    const old = 'set -uo pipefail\nreport=$(node scripts/check-deploy-drift.mjs)\nstatus=$?\necho "$report" | tee -a "$GITHUB_STEP_SUMMARY"\nexit $status';
    const summary = `${work}/summary-old.md`;
    writeFileSync(summary, '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', old], {
      cwd: REPO,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_EXIT: '1', GITHUB_STEP_SUMMARY: summary },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(readFileSync(summary, 'utf8')).toBe('');
  });
});

/** The issue step pipes `gh issue list` through jq, which GitHub's runners have. */
describe.skipIf(!TOOLS.ready)(`monitor-deploy-drift.yml workflow-health issue (#1661): run with bash -e${SKIPPED}`, () => {
  const RUN_URL = 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/1';
  const REPO_NAME = 'saulpatinojr/HCW-HybridCloudWorks';
  const MARKER = '<!-- workflow-health findings:';
  const KEY = `${MARKER} .github/workflows/update-avm-versions.yml:failing -->`;
  const REPORT = `## Workflow health\n\n- \`.github/workflows/update-avm-versions.yml\` — last 2 scheduled runs failed\n\n${KEY}\n`;
  let work;
  let bin;
  let runs = 0;

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'health-issue-')));
    bin = `${work}/bin`;
    mkdirSync(bin);
    // A stand-in for node: it records the arguments it was started with, one
    // line joined by `|`, and exits with the code the test set. The step
    // hands the issue to scripts/sync-issue.mjs, whose own cases (finding the
    // issue, and not posting the same findings twice, #1688) are in
    // sync-issue.test.mjs; what is run here is the shell that stayed.
    writeFileSync(`${bin}/node`, ['#!/usr/bin/env bash', '(IFS="|"; printf "%s\\n" "$*") >> "$NODE_LOG"', 'exit "${FAKE_NODE_EXIT:-0}"', ''].join('\n'), {
      mode: 0o755,
    });
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** Runs the issue step with the health step's exit code, and returns each `node` call as a list of arguments. */
  function runIssue(healthExit, { report = REPORT, nodeExit = 0 } = {}) {
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    writeFileSync(`${dir}/health.md`, report);
    writeFileSync(`${dir}/node.log`, '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', stepOf('workflows', ISSUE_STEP).run], {
      cwd: REPO,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        NODE_LOG: `${dir}/node.log`,
        FAKE_NODE_EXIT: String(nodeExit),
        GH_TOKEN: 'not-a-real-token',
        REPO: REPO_NAME,
        RUN_URL,
        HEALTH_EXIT: String(healthExit),
      },
      encoding: 'utf8',
    });
    const calls = readFileSync(`${dir}/node.log`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('|'));
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, dir };
  }

  it('a finding: one call that reports, by the Platform label and exact title, as a comment unless the newest report already ends with these findings', () => {
    const got = runIssue(1);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      ['scripts/sync-issue.mjs', '--repo', REPO_NAME, '--state', 'open', '--label', 'Platform', '--title', ISSUE_TITLE, '--update', 'comment', '--skip-repeat', MARKER, '--body-file', `${got.dir}/health-issue.md`],
    ]);
  });

  it('the text it writes carries the run, the report with its findings line, and what to do', () => {
    const got = runIssue(1);
    const body = readFileSync(`${got.dir}/health-issue.md`, 'utf8');
    expect(body).toContain(`Delivery-health check, run ${RUN_URL}, `);
    expect(body).toContain('update-avm-versions.yml');
    expect(body).toContain(KEY);
    expect(body).toContain('**What to do:**');
    // The marker the script is told to compare is the start of the line the report carries.
    expect(KEY.startsWith(MARKER)).toBe(true);
  });

  it('exit 1 with no findings line is an uncaught crash, not a report: the issue script is never started', () => {
    const got = runIssue(1, { report: 'TypeError: something broke\n' });
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([]);
    expect(got.stdout).toContain('without a findings line');
  });

  it('clean: one call that closes, on any branch, with a comment naming the run, and no text file is written', () => {
    const got = runIssue(0);
    expect(got.status, got.stderr).toBe(0);
    expect(got.calls).toEqual([
      ['scripts/sync-issue.mjs', '--repo', REPO_NAME, '--state', 'closed', '--label', 'Platform', '--title', ISSUE_TITLE, '--close-comment', `Clean again: run ${RUN_URL} found no broken or failing workflow.`],
    ]);
    expect(got.calls[0]).not.toContain('--close-only-on-ref');
    expect(existsSync(`${got.dir}/health-issue.md`)).toBe(false);
  });

  it('the step fails when the issue script does, on either path', () => {
    expect(runIssue(0, { nodeExit: 1 }).status).not.toBe(0);
    expect(runIssue(1, { nodeExit: 1 }).status).not.toBe(0);
  });

  /** Runs the last step, which fails the job on a non-zero code. */
  function runFail(healthExit) {
    return spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', stepOf('workflows', FAIL_STEP).run], {
      cwd: REPO,
      env: { ...process.env, HEALTH_EXIT: healthExit },
      encoding: 'utf8',
    });
  }

  it('the last step keeps the job red with the code the check gave, and says which case it was', () => {
    const one = runFail('1');
    expect(one.status).toBe(1);
    expect(one.stdout).toContain('broken or keeps failing');
    const two = runFail('2');
    expect(two.status).toBe(2);
    expect(two.stdout).toContain('could not be read');
    // An empty output (the step wrote none) is still a failure, not a pass.
    expect(runFail('').status).toBe(1);
  });
});
