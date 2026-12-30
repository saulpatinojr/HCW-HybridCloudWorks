/**
 * The shell and the step order in `.github/workflows/ci.yml`, run and read for
 * real (#1428).
 *
 * `ci-filters.test.mjs` checks that every job's `filter` (a pattern for file
 * paths: the job runs on a pull request only when the pull request changes a
 * file the pattern matches) lists the files its tests read. Two things it
 * cannot see are checked here instead.
 *
 * ## 1. A filter that `grep` cannot read must stop the job, not switch it off
 *
 * Each job decides whether it is needed in a "change detection" step that runs
 * `grep -E` with the filter over the list of changed files. `grep` answers 0
 * (a changed file matches), 1 (none does) or 2 (it could not read the pattern,
 * for example because a parenthesis is never closed). Written as
 * `if grep -qE ...; then`, the 2 counts as "no", the job is skipped as "no
 * relevant change", and the pull request looks green. The steps now keep the
 * answer and fail the step on anything but 0 or 1.
 *
 * Every such step runs one script, `scripts/ci-what-changed.sh`, with its own
 * filter. This file takes each step's command out of ci.yml, runs it with bash
 * against a small git repository it makes in the temporary folder (the script
 * is in that repository's first commit), and looks at the exit code, the
 * `relevant=` line the step writes for the later steps, and what it says. It
 * does this with the job's real filter (a match, no match) and with
 * deliberately broken ones.
 *
 * Until 2026-12-30 the script's shell was pasted into each of the eleven
 * steps. `fixtures/ci-detect-step-before.sh` keeps that shell as it was, and
 * one group of bash tests runs it beside each step, case by case, and
 * expects the same exit code, the same `relevant=` line and the same words.
 * That comparison covers a pull request, a merge queue entry and a run
 * started by hand, which the script still answers as the old shell did.
 *
 * A push to `main` (a merge) is the one deliberate difference (owner decision
 * 2026-12-30): the old shell answered yes to every filter, and the script
 * compares the push with the commit `main` was on before it. Those cases, and
 * the nightly run that still answers yes to everything, have a group of their
 * own with the new expected answers written out.
 *
 * ## 2. The path-filter guard must run on every pull request
 *
 * The guard lives in the scripts package. Its row only runs the tests when
 * the pull request changes something that row's filter matches, so a pull
 * request that changed only a frontend or functions test did not run the
 * guard until after the merge. The step "CI path filters list every file the
 * tests read" runs the guard on every pull request, outside the filter, as the
 * two checks next to it already do (see oidc-subjects.test.mjs). The tests
 * below read ci.yml to make sure nothing can put a filter in front of that
 * step: not the workflow trigger, not the job, not the step's own condition.
 * They also work out, for a pull request that changes only one frontend test
 * file, which steps of each row would run.
 *
 * ## 3. Every job that runs repository code has a time limit (#1441)
 *
 * A job with no `timeout-minutes` gets GitHub's default of six hours. A test
 * that loops forever (an import cycle the path-filter guard fails to notice,
 * say) never gives control back to vitest, so vitest's own timeout cannot
 * stop it, and the pull request sits on "pending" for hours instead of going
 * red. The last part of this file reads every workflow in
 * `.github/workflows/` and fails when a job that checks out this repository
 * and then runs a shell step has no limit of its own. A job that opens a
 * firewall window in Azure and closes it in an `always()` step also needs a
 * limit on each step up to the close, adding up to less than the job's limit,
 * so the job's limit can never cancel it while a window is open (3b).
 *
 * Needs bash, git and grep on the path. Where one is missing the tests that
 * run the shell are skipped, and their names say so; on GitHub Actions a test
 * fails if they are missing, so the shell tests cannot go quiet in CI.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMPONENTS, verifyMatrix, verifyRows } from './lib/ci-filters.mjs';
// Jobs and steps are cut out of the workflow text by their indentation (shared with iac-workflow-steps.test.mjs).
import { findBashTools, GIT_TEST_CONFIG, parseJobs } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const CI = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n');

const GUARD_STEP = 'CI path filters list every file the tests read';
const BUILD_STEP = 'Build the verify matrix';
const PREVIOUS_STEP = 'Was the CI run before this push green';
const SCRIPTS_ROW = 'scripts (operations)';

const JOBS = parseJobs(CI);
const CHANGES = JOBS.find((job) => job.key === 'changes');
const VERIFY = JOBS.find((job) => job.key === 'verify');
// The verify matrix's rows, as the `changes` job holds them since #1545's
// third pull request: each with the filter of the detect step its id names.
const ROWS = verifyRows(CI);
const scriptsRow = ROWS.find((row) => row.name === SCRIPTS_ROW);

/** The one script every change-detection step runs, and its text. */
const DETECT_SCRIPT = 'scripts/ci-what-changed.sh';
const DETECT_SHELL = readFileSync(join(REPO, DETECT_SCRIPT), 'utf8').replace(/\r\n/g, '\n');
/** The script that asks, once on a push, whether the CI run on the commit before it was green, and its text. */
const PREVIOUS_SCRIPT = 'scripts/ci-previous-run-green.sh';
const PREVIOUS_SHELL = readFileSync(join(REPO, PREVIOUS_SCRIPT), 'utf8').replace(/\r\n/g, '\n');
/** A detect step's whole `run:`: the script, then what to print on a match and on no match. */
const DETECT_CALL = /^bash scripts\/ci-what-changed\.sh "([^"$`\\]+)" "([^"$`\\]+)"$/;
const isDetect = (step) => step.run?.includes(DETECT_SCRIPT) === true;

/** The change-detection steps: every step that runs the script. */
const DETECT_STEPS = JOBS.flatMap((job) => job.steps.filter(isDetect).map((step) => ({ job: job.key, step })));

/**
 * Where a path that matches each step's real filter lives, by the step's
 * name (all eleven live in the `changes` job since #1545: five for the jobs
 * with an `if:`, six for the rows of the verify matrix, which take one
 * from the row's folder). A step this table does not know fails the test
 * that needs it, so a new one is noticed.
 */
const MATCHING_PATH = {
  'Detect frontend changes for the browser suites': 'frontend/e2e/zz-probe.spec.js',
  'Detect lab-host changes': 'lab-host/ansible/site.yml',
  'Detect lab-host role changes': 'lab-host/ansible/roles/hardening/tasks/ufw.yml',
  'Detect lab-host/coder changes': 'lab-host/coder/compose.yaml',
  'Detect harness changes': 'hooks/claude_event.py',
  'Detect changes for the frontend row': 'frontend/zz-probe.txt',
  'Detect changes for the functions (azure) row': 'functions/zz-probe.txt',
  'Detect changes for the scripts (operations) row': 'scripts/zz-probe.txt',
  'Detect changes for the vps-agent row': 'vps-agent/zz-probe.txt',
  'Detect changes for the edge (availability probe) row': 'edge/availability-probe/zz-probe.txt',
  'Detect changes for the agentic-worker row': 'agentic-worker/zz-probe.txt',
};

/**
 * Which `changes` steps count a change to ci.yml alone as a reason to run
 * their job, by step id (the step's WORKFLOW_SELF_TRIGGER setting; #1545,
 * the owner's question of 2026-11-04). The cheap, lint-class jobs keep it:
 * a workflow edit that broke their install or run lines should turn red on
 * the pull request that made it, and they cost about a minute. The expensive
 * jobs drop it: the browser suites (19 minutes, mostly installing Chromium),
 * the role tests (nine minutes, 195 s of them one ufw test) and the Coder
 * template checks (two minutes of Terraform) read no line of ci.yml that an
 * edit could break, and ran in full on every workflow-only pull request
 * (#1549 paid the whole lab-host suite for a change that moved no lab-host
 * file). A step missing from this table, or one whose setting differs, fails
 * the test below, so moving a job between the two lists is a deliberate edit
 * here as well as in ci.yml. Every verify row keeps it: a row's install and
 * run lines are in this file, so a workflow edit that broke them should turn
 * red on the pull request that made it, and the scripts row reads the
 * workflow files anyway.
 */
const SELF_TRIGGER = {
  e2e: 'false',
  ansible: 'true',
  roletests: 'false',
  coder: 'false',
  harness: 'true',
  frontend: 'true',
  functions: 'true',
  scripts: 'true',
  'vps-agent': 'true',
  edge: 'true',
  'agentic-worker': 'true',
};

/**
 * The files outside lab-host/ansible/ that the role tests assert on (not
 * merely skip without), by the test that reads them, read from the tests on
 * 2026-11-04 (the review of #1545's second pull request). The `roletests`
 * filter must match every one, or a pull request that changes only that
 * file merges with `gate` green and the test goes red on the push to
 * `main`. A new read outside lab-host/ansible/ is added here and to the
 * filter together.
 */
const ROLE_TEST_READS = {
  'caddy/tests/caddy-adapt.test.sh': ['infra-lab/variables.tf'],
  'coder/tests/coder-signin.test.sh': ['docs/runbooks/labs-host.md', 'lab-host/README.md'],
  'coder/tests/hcw-coder-automation.test.py': ['lab-host/bootstrap.sh', 'docs/runbooks/labs-host.md'],
  'coder/tests/hcw-coder-template-push.test.sh': ['lab-host/coder/docker-compose.yml', 'lab-host/bootstrap.sh', 'lab-host/README.md'],
  'hardening/tests/hcw-held-upgradable.test.sh': ['infra/lab-hybrid.tf'],
  'hardening/tests/hcw-playbook-drift.test.sh': ['infra/lab-hybrid.tf'],
  'hardening/tests/hcw-reboot-when-idle.test.sh': ['lab-host/coder/templates/hcw-lab/main.tf', 'vps-agent/lib/docker-runner.js'],
  'lab_images/tests/lab-images-role.test.sh': ['lab-host/coder/templates/hcw-lab/main.tf'],
  'labs_agent/tests/hcw-labjob-sweep.test.sh': ['vps-agent/lib/docker-runner.js'],
  'portainer/tests/hcw-portainer-check.test.py': ['vps-agent/bin/report-host-check.js'],
  'vault_tools/tests/hcw-vault-set.test.sh': ['lab-host/bootstrap.sh'],
};

/** A docs page the role tests and some rows read and the others do not: the push cases' mixed answer. */
const DOCS_PAGE = 'docs/runbooks/labs-host.md';
/** SHA-256 of the lines of fixtures/ci-detect-step-before.sh that are not comments (the old shell, kept to compare with). */
const BEFORE_SHELL_SHA256 = 'bcb93158660f03d88d3790324ba75355b960e8a73fe87afaba0c7eb4197426f4';

/** For a test that runs every detect step in a loop: about 0.2 s a step on a Windows computer, well under 0.1 s on a runner. */
const LOOP_TIMEOUT = 120_000;

/** One entry per detection step; the six that answer for a verify row carry that row. */
const ENTRIES = DETECT_STEPS.map(({ job, step }) => {
  const row = ROWS.find((candidate) => candidate.id === step.id);
  return { job, step, row, label: `${job} / ${step.name}`, filter: step.env.FILTER, path: MATCHING_PATH[step.name] };
});
/** Every step once (each runs once now that no step is shared by the matrix rows). */
const DISTINCT = ENTRIES;
const byLabel = (entries) => entries.map((entry) => [`${entry.job}: ${entry.step.name}`, entry]);

/**
 * Evaluates the conditions ci.yml writes in `if:`: `==` and `!=` between a
 * context value (matrix.name, matrix.relevant) and a quoted string, joined
 * with `&&` and `||`. Anything else throws, so a condition this cannot read
 * is noticed rather than guessed.
 */
function evaluate(condition, context) {
  const value = (token) => {
    const text = token.trim();
    const literal = text.match(/^'([^']*)'$/);
    if (literal) return literal[1];
    if (/^[A-Za-z]+(\.[A-Za-z-]+)*$/.test(text)) return text.split('.').reduce((object, key) => object?.[key], context) ?? '';
    throw new Error(`cannot evaluate "${text}" in "${condition}"`);
  };
  const comparison = (part) => {
    const found = part.match(/^(.+?)\s*(==|!=)\s*(.+)$/);
    if (!found) throw new Error(`cannot evaluate "${part}" in "${condition}"`);
    const same = value(found[1]) === value(found[3]);
    return found[2] === '==' ? same : !same;
  };
  return condition.split('||').some((alternative) => alternative.split('&&').every(comparison));
}

/**
 * The names of the steps of the `verify` job that run for `row` when its
 * detect step in the `changes` job wrote `relevant=<relevant>` (the build
 * step puts that answer on the row as `matrix.relevant`). Every step before
 * them is taken to have passed (GitHub adds `success() &&` to a condition
 * that has no status check of its own). Only the steps this file is about
 * are worked out; the others are left out of the answer.
 */
function stepsThatRun(row, relevant) {
  const context = { matrix: { ...row, relevant } };
  const wanted = new Set(['Install (lockfile-strict)', GUARD_STEP, 'Test']);
  return VERIFY.steps.filter((step) => wanted.has(step.name) && (step.if === undefined || evaluate(step.if.replace(/^\$\{\{\s*|\s*\}\}$/g, ''), context))).map((step) => step.name);
}

// ---------------------------------------------------------------------------
// 1. What the change-detection steps are made of, read as text.
// ---------------------------------------------------------------------------
describe('ci.yml change-detection steps: what they are made of (#1428)', () => {
  it('finds the matrix rows and the eleven change-detection steps (a quiet parse would make every test below pass for nothing)', () => {
    expect(ROWS.map((row) => row.dir)).toEqual(COMPONENTS.map((component) => component.dir));
    // All eleven live in the `changes` job (#1545): five whose outputs the jobs
    // with an `if:` read, then one per verify row, read by the build step.
    expect(DETECT_STEPS.map(({ job, step }) => `${job}: ${step.name}`)).toEqual([
      'changes: Detect frontend changes for the browser suites',
      'changes: Detect lab-host changes',
      'changes: Detect lab-host role changes',
      'changes: Detect lab-host/coder changes',
      'changes: Detect harness changes',
      'changes: Detect changes for the frontend row',
      'changes: Detect changes for the functions (azure) row',
      'changes: Detect changes for the scripts (operations) row',
      'changes: Detect changes for the vps-agent row',
      'changes: Detect changes for the edge (availability probe) row',
      'changes: Detect changes for the agentic-worker row',
    ]);
    expect(ENTRIES).toHaveLength(ROWS.length + 5);
    expect(ENTRIES.filter((entry) => entry.row).map((entry) => entry.row.name)).toEqual(ROWS.map((row) => row.name));
    expect(VERIFY.steps.map((step) => step.name)).not.toContain('Detect component changes');
  });

  // The point of the `changes` job: a job that is not needed is skipped
  // outright (no runner), and the gate counts a skipped job as fine. Each
  // answer must reach the job that reads it, and the gate must wait for
  // every job, or a failure could go unreported.
  it('each `changes` answer is a job output that exactly one job reads in its `if:`, and the gate needs every other job (#1545)', () => {
    const changes = JOBS.find((job) => job.key === 'changes');
    const outputs = changes.lines.filter((line) => /^ {6}[a-z0-9]+: \$\{\{ steps\.[a-z0-9]+\.outputs\.relevant \}\}$/.test(line)).map((line) => line.trim().split(':')[0]);
    // `frontend` is the frontend row's own answer, read a second time by the
    // `frontend-unit` job (the unit suite's shards, #1545's fourth pull request).
    // `functions` is the functions row's answer, read by the `coverage` job
    // beside `frontend`: it uploads only when both reports were made, so its
    // `if:` is longer than the one line the other readers have.
    expect(outputs).toEqual(['e2e', 'ansible', 'roletests', 'coder', 'harness', 'frontend', 'functions']);
    const coverageJob = JOBS.find((job) => job.key === 'coverage');
    const coverageIf = coverageJob.lines.find((line) => /^ {4}if:/.test(line));
    expect(coverageIf).toContain("needs.changes.outputs.frontend == 'true' && needs.changes.outputs.functions == 'true'");
    expect(JOBS.filter((job) => job.lines.some((line) => line.includes('needs.changes.outputs.functions'))).map((job) => job.key)).toEqual(['coverage']);
    for (const output of outputs) {
      const ids = changes.steps.filter((step) => step.id === output);
      expect(ids, `output ${output} has no step with that id`).toHaveLength(1);
      expect(ids[0].run).toMatch(DETECT_CALL);
      if (output === 'functions') continue;
      const readers = JOBS.filter((job) => job.lines.some((line) => line === `    if: needs.changes.outputs.${output} == 'true'`));
      expect(readers.map((job) => job.key), `output ${output} must be read by exactly one job`).toHaveLength(1);
      expect(readers[0].lines, `${readers[0].key} must need changes`).toContain('    needs: changes');
    }
    // The sixth output is the verify matrix itself: the build step's JSON,
    // which the verify job reads with fromJSON and nothing else reads.
    expect(CHANGES.lines).toContain('      verify: ${{ steps.verify.outputs.matrix }}');
    const build = CHANGES.steps.find((step) => step.name === BUILD_STEP);
    expect(build.id).toBe('verify');
    expect(build.env.STEPS).toBe('${{ toJSON(steps) }}');
    expect(build.run).toContain('echo "matrix=$(jq -c \'{include: .}\' <<<"$include")" >> "$GITHUB_OUTPUT"');
    expect(VERIFY.lines).toContain('    needs: changes');
    expect(VERIFY.lines).toContain('      matrix: ${{ fromJSON(needs.changes.outputs.verify) }}');
    expect(JOBS.filter((job) => job.lines.some((line) => line.includes('needs.changes.outputs.verify'))).map((job) => job.key)).toEqual(['verify']);
    const gate = JOBS.find((job) => job.key === 'gate');
    const needs = gate.lines.find((line) => /^ {4}needs:/.test(line));
    const named = needs.replace(/^ {4}needs:\s*\[|\]\s*$/g, '').split(',').map((name) => name.trim()).sort();
    expect(named).toEqual(JOBS.map((job) => job.key).filter((key) => key !== 'gate').sort());
    expect(gate.lines).toContain('    if: ${{ !cancelled() }}');
    expect(gate.steps[0].env.RESULTS).toBe('${{ toJSON(needs) }}');
    expect(gate.steps[0].run).toMatch(/"failure" or \.value\.result == "cancelled"/);
  });

  // Which jobs a workflow-only pull request runs is a decision, pinned here
  // (see SELF_TRIGGER), and the lint job and the role tests job are two
  // jobs with two filters: the lint's is lab-host/ whole, the tests' is the
  // roles, group_vars and inventory plus the files outside lab-host/ansible/
  // that the tests read (#1545, the second pull request).
  it('every `changes` detect step says whether a change to ci.yml alone counts, as SELF_TRIGGER pins it', () => {
    const changes = JOBS.find((job) => job.key === 'changes');
    const found = Object.fromEntries(DETECT_STEPS.map(({ step }) => [step.id, step.env.WORKFLOW_SELF_TRIGGER]));
    expect(found).toEqual(SELF_TRIGGER);
    // The only other steps with an id: the one look at the run before a push, whose answer every
    // detect step reads, and the build step, which decides nothing itself.
    expect(changes.steps.filter((step) => step.id && !isDetect(step)).map((step) => step.name)).toEqual([PREVIOUS_STEP, BUILD_STEP]);
    // The switch is read with a default of true, so an unset value fails toward running.
    expect(DETECT_SHELL).toContain('if [ "${WORKFLOW_SELF_TRIGGER:-true}" != "true" ]; then');
    const lint = changes.steps.find((step) => step.id === 'ansible');
    const tests = changes.steps.find((step) => step.id === 'roletests');
    expect(lint.env.FILTER).toBe('^lab-host/');
    expect(tests.env.FILTER).toMatch(/^\^lab-host\/\(ansible\/\(roles\|group_vars\|inventory\)\/\|/);
    expect(JOBS.find((job) => job.key === 'ansible-lint').steps.map((step) => step.name)).toEqual([
      'Checkout',
      'Set up Python',
      'Install ansible-lint and ansible-core',
      'Install the pinned collections',
      'ansible-lint (production profile)',
      'Playbook syntax check',
      'Argument spec defaults are set',
    ]);
    const roleTests = JOBS.find((job) => job.key === 'role-tests');
    expect(roleTests.lines).toContain('    name: lab-host role tests');
    expect(roleTests.steps.filter((step) => /roles\/[a-z_]+\/tests\//.test(step.run ?? '')).length).toBeGreaterThan(20);
    expect(JOBS.find((job) => job.key === 'ansible-lint').steps.some((step) => /roles\/[a-z_]+\/tests\//.test(step.run ?? ''))).toBe(false);
  });

  // The split's own risk: a test that reads a file the filter does not name
  // runs only after the merge. Every role test file is a step of the job,
  // every file a test asserts on outside lab-host/ansible/ matches the
  // filter, and every file the table names is still read by that test.
  it('every role test file is a step of the role tests job, and every file a role test reads outside lab-host/ansible/ matches its filter', () => {
    const roles = join(REPO, 'lab-host', 'ansible', 'roles');
    const testFiles = readdirSync(roles)
      .flatMap((role) => (existsSync(join(roles, role, 'tests')) ? readdirSync(join(roles, role, 'tests')).filter((name) => /\.test\.(sh|py)$/.test(name)).map((name) => `${role}/tests/${name}`) : []))
      .sort();
    expect(testFiles.length).toBeGreaterThan(20);
    const runs = JOBS.find((job) => job.key === 'role-tests').steps.map((step) => step.run ?? '');
    for (const file of testFiles) expect(runs.some((run) => run.includes(`roles/${file}`)), `${file} is not run by any step of the role tests job`).toBe(true);

    const filter = new RegExp(JOBS.find((job) => job.key === 'changes').steps.find((step) => step.id === 'roletests').env.FILTER);
    for (const [file, reads] of Object.entries(ROLE_TEST_READS)) {
      expect(testFiles, `${file} in ROLE_TEST_READS is not a role test file`).toContain(file);
      const text = readFileSync(join(roles, file), 'utf8');
      for (const read of reads) {
        expect(filter.test(read), `${read} is read by ${file} but the role tests filter does not match it`).toBe(true);
        expect(existsSync(join(REPO, read)), `${read} (read by ${file}) does not exist`).toBe(true);
        // The test names the file somewhere: by its last path part at least (the tests build the path from their own folder).
        expect(text.includes(read.split('/').at(-1)), `${file} no longer names ${read}; drop it from ROLE_TEST_READS`).toBe(true);
      }
    }
    expect(filter.test('.github/workflows/ci.yml'), 'the role tests filter must not name ci.yml: the switch takes it out').toBe(false);
  });

  it('no step in ci.yml decides with `if grep`, because grep answering 2 would read as "no"', () => {
    const offenders = [];
    for (const job of JOBS) {
      for (const step of job.steps) {
        for (const line of (step.run ?? '').split('\n')) {
          if (/^\s*(if|elif|while|until)\s+!?\s*grep\b/.test(line)) offenders.push(`${job.key} / ${step.name}: ${line.trim()}`);
        }
      }
    }
    expect(
      offenders,
      'These steps test grep inside an `if`. grep exits 2 when it cannot read its pattern, and `if` takes that as "no match", so a broken filter ' +
        'would skip the job. Keep the exit status instead (status=0; grep ... || status=$?) and fail the step on anything but 0 or 1, as the ' +
        'change-detection steps do:\n  ' +
        offenders.join('\n  ')
    ).toEqual([]);
  });

  it.each(DETECT_STEPS.map(({ job, step }) => [`${job}: ${step.name}`, step]))('%s takes its filter from FILTER', (_label, step) => {
    expect(step.env.FILTER, 'the step has no FILTER in its env: block').toBeTruthy();
    expect(DETECT_SHELL).toContain('"(${FILTER})"');
  });

  // One script, so a reader meets the deciding lines once. A step's `run:` is
  // the call and nothing else: no second command that could write another
  // answer, and the same three settings handed over in `env:`.
  it('every step runs the one script and nothing else, and hands it the same four settings', () => {
    for (const { step } of DETECT_STEPS) {
      expect(step.run, `${step.name}: run: must be the script with its two messages`).toMatch(DETECT_CALL);
      expect(Object.keys(step.env), step.name).toEqual(['BASE_SHA', 'FILTER', 'WORKFLOW_SELF_TRIGGER', 'PREVIOUS_RUN_GREEN']);
      expect(step.env.BASE_SHA, step.name).toBe('${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}');
      // The one answer of the step before them all, so the eleven cannot disagree.
      expect(step.env.PREVIOUS_RUN_GREEN, step.name).toBe('${{ steps.previous.outputs.green }}');
    }
    const decisive = DETECT_SHELL.split('\n').filter((line) => !/^\s*#/.test(line) && /\bstatus\b|grep -qE|::error /.test(line));
    expect(decisive.length, 'no deciding lines found in the script').toBeGreaterThanOrEqual(5);
    // The script is in the repository the `changes` job checks out before the first detect step.
    expect(CHANGES.steps[0].name).toBe('Checkout');
    expect(CHANGES.steps.slice(1).filter((step) => !isDetect(step)).map((step) => step.name)).toEqual([PREVIOUS_STEP, BUILD_STEP]);
    // The look at the run before this push comes before every detect step, which read its answer.
    expect(CHANGES.steps[1].name).toBe(PREVIOUS_STEP);
  });

  // A merge runs the jobs for what it changed only while the run before it
  // was green. That is worked out once, by one step, on a push only; and the
  // token it needs is handed to that step and to nothing else. On a pull
  // request the scripts are the pull request's own copies, so no step of the
  // job may hold a token there.
  it('one step looks up the run before a push, on a push only, and it alone holds the token', () => {
    const previous = CHANGES.steps.find((step) => step.name === PREVIOUS_STEP);
    expect(previous.id).toBe('previous');
    expect(previous.if).toBe("github.event_name == 'push'");
    expect(previous.run).toBe(`bash ${PREVIOUS_SCRIPT}`);
    expect(previous.env).toEqual({ GH_TOKEN: '${{ github.token }}' });
    // No token anywhere else in the job: not in its own env, not in another step.
    const tokenLines = CHANGES.lines.filter((line) => /github\.token|secrets\.|GH_TOKEN|GITHUB_TOKEN/.test(line) && !/^\s*#/.test(line));
    expect(tokenLines).toEqual(['          GH_TOKEN: ${{ github.token }}']);
    for (const step of CHANGES.steps.filter((candidate) => candidate !== previous)) {
      expect(Object.keys(step.env ?? {}).filter((key) => /TOKEN/.test(key)), step.name).toEqual([]);
    }
    // What the token may do: read the repository and read workflow runs, nothing else.
    const at = CHANGES.lines.indexOf('    permissions:');
    expect(CHANGES.lines.slice(at, at + 3)).toEqual(['    permissions:', '      contents: read', '      actions: read']);
    expect(CHANGES.lines.filter((line) => /^ {6}[a-z-]+: (read|write|none)$/.test(line))).toHaveLength(2);
    // The script does the same request as the deploy check, and never fails the step.
    expect(PREVIOUS_SHELL).toContain('actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=20');
    expect(PREVIOUS_SHELL).toContain('timeout "${LOOKUP_SECONDS:-20}" gh api');
    expect(PREVIOUS_SHELL.split('\n').filter((line) => /^set -/.test(line))).toEqual(['set -uo pipefail']);
    expect(DETECT_SHELL).toContain('if [ "${PREVIOUS_RUN_GREEN:-}" != "true" ]; then');
  });

  // The commit a push is compared with is handed over once, for the whole
  // job, so the eleven steps stay alike. The script reads it for a push only.
  it('the `changes` job hands the script the commit main was on before a push, once, in its own env', () => {
    const at = CHANGES.lines.indexOf('    env:');
    expect(at, 'the changes job has no env: block of its own').toBeGreaterThan(-1);
    expect(CHANGES.lines[at + 1]).toBe('      BEFORE_SHA: ${{ github.event.before }}');
    expect(CHANGES.lines[at + 2]).toBe('    outputs:');
    expect(CI.split('\n').filter((line) => line.includes('github.event.before'))).toHaveLength(1);
    expect(DETECT_SHELL).toContain('BASE_SHA="${BEFORE_SHA:-}"');
  });

  // A detect step written by hand in some job would decide what runs without
  // the script's rules (the failed diff, the unreadable filter, the push).
  it('no `run:` in ci.yml lists the changed files itself: only the script does', () => {
    const offenders = JOBS.flatMap((job) => job.steps.filter((step) => (step.run ?? '').includes('git diff --name-only')).map((step) => `${job.key} / ${step.name}`));
    expect(offenders, 'These steps run `git diff --name-only` themselves. Call scripts/ci-what-changed.sh from a detect step of the `changes` job instead.').toEqual([]);
    expect(DETECT_SHELL).toContain('git diff --name-only --no-renames "${BASE_SHA}" HEAD');
  });

  it('says in the failure message which job and which filter could not be read', () => {
    const error = DETECT_SHELL.split('\n').find((line) => line.includes('::error '));
    expect(error, `no ::error line in ${DETECT_SCRIPT}`).toBeDefined();
    // The annotation points at ci.yml and has a title, so the failed check shows where to look.
    expect(error).toContain('file=.github/workflows/ci.yml,title=Path filter could not be read::');
    expect(error).toContain('${GITHUB_JOB}');
    expect(error).toContain('${FILTER}');
  });
});

// ---------------------------------------------------------------------------
// 1 (continued). The same steps, run with bash.
// ---------------------------------------------------------------------------
const TOOLS = findBashTools();
/** jq and timeout, which the lookup of the run before a push needs beside bash; both are on the runner image. */
const LOOKUP_TOOLS = TOOLS.ready && spawnSync('bash', ['-c', 'command -v jq >/dev/null && command -v timeout >/dev/null'], { encoding: 'utf8' }).status === 0;
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('ci.yml change-detection steps: bash is there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash, git and grep are present, so the shell tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
    expect(LOOKUP_TOOLS, 'jq or timeout is not on the path of bash').toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`ci.yml change-detection steps: run with bash${SKIPPED}`, () => {
  let work;
  let repo;
  let outputs;
  let baseSha;
  let counter = 0;

  /** The environment of a child process: ours, without git's own variables (a git hook sets some) and the ones the steps read. */
  function cleanEnv(extra) {
    const env = { ...process.env };
    for (const name of Object.keys(env)) {
      if (name.startsWith('GIT_') || name === 'FILTER' || name === 'BASE_SHA' || name === 'BEFORE_SHA' || name === 'PREVIOUS_RUN_GREEN' || name === 'GH_TOKEN' || name === 'GITHUB_TOKEN' || name === 'WORKFLOW_SELF_TRIGGER') delete env[name];
    }
    return { ...env, ...extra };
  }

  const git = (...args) => {
    const result = spawnSync('git', [...GIT_TEST_CONFIG, ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({}),
    });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };

  /** A commit on top of `parent` (the base, unless named) that adds `files`, tagged `tag`: the head of a pull request that changes only them. */
  const commit = (tag, files, parent = 'base') => {
    git('checkout', '-q', '--detach', parent);
    for (const file of files) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), `${tag}\n`);
    }
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', tag);
    git('tag', tag);
  };

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'ci-steps-')));
    repo = `${work}/repo`;
    outputs = `${work}/outputs`;
    mkdirSync(repo);
    mkdirSync(outputs);
    git('init', '-q');
    writeFileSync(join(repo, 'README.md'), 'base\n');
    // The script the steps run, in the first commit: as on a runner it is in
    // the checkout, and no later commit of this repository changes it.
    mkdirSync(join(repo, 'scripts'));
    copyFileSync(join(REPO, DETECT_SCRIPT), join(repo, DETECT_SCRIPT));
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', 'base');
    git('tag', 'base');
    baseSha = git('rev-parse', 'base');
    // One commit per path, so a test learns whether the step's OWN filter matched its OWN path.
    ENTRIES.forEach((entry, i) => {
      if (entry.path) commit(`probe-${i}`, [entry.path]);
      // ci.yml beside the matching file: the self-trigger switch must take out ci.yml alone, never the file.
      if (entry.path) commit(`workflow-plus-${i}`, ['.github/workflows/ci.yml', entry.path]);
    });
    commit('unrelated', ['notes/zz-unrelated.txt']);
    commit('workflow', ['.github/workflows/ci.yml']);
    commit('frontend-test-only', ['frontend/src/x.test.jsx']);
    // For the push cases: a docs page some filters name and others do not,
    // and two commits that arrive in one push (a functions file, then a note).
    commit('docs-page', [DOCS_PAGE]);
    commit('functions-first', ['functions/zz-probe.txt']);
    commit('functions-then-note', ['notes/zz-second.txt'], 'functions-first');
  }, 60_000);

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  /**
   * Run the step's shell the way a runner does (`bash -e`), on the commit `tag`, as a pull request whose base is `base`.
   * `before` is what the `changes` job hands over as BEFORE_SHA (the commit main was on before a push); left out, it is not set.
   * `previous` is PREVIOUS_RUN_GREEN, the answer of the step that looked up the CI run on that commit; left out, it is not set.
   */
  function run(entry, { tag, filter = entry.filter, base = baseSha, event = 'pull_request', shell = entry.step.run, self = entry.step.env.WORKFLOW_SELF_TRIGGER, before, previous }) {
    git('checkout', '-q', '--detach', tag);
    const output = `${outputs}/out-${(counter += 1)}.txt`;
    // The step's own WORKFLOW_SELF_TRIGGER, when it has one (without it the shell defaults to true).
    const selfTrigger = self === undefined ? {} : { WORKFLOW_SELF_TRIGGER: self };
    const pushedBefore = { ...(before === undefined ? {} : { BEFORE_SHA: before }), ...(previous === undefined ? {} : { PREVIOUS_RUN_GREEN: previous }) };
    const result = spawnSync('bash', ['-e', '-c', shell], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ GITHUB_EVENT_NAME: event, GITHUB_JOB: entry.job, GITHUB_OUTPUT: output, BASE_SHA: base, FILTER: filter, ...selfTrigger, ...pushedBefore }),
    });
    return { status: result.status, log: `${result.stdout}${result.stderr}`, written: existsSync(output) ? readFileSync(output, 'utf8') : '' };
  }
  const probeTag = (entry) => `probe-${ENTRIES.indexOf(entry)}`;

  describe('with the real filters', () => {
    it.each(ENTRIES.map((entry) => [entry.label, entry]))('%s: a changed file the filter matches means relevant=true', (_label, entry) => {
      expect(entry.path, `no path that matches the filter of "${entry.job}" is named in MATCHING_PATH`).toBeTruthy();
      expect(new RegExp(entry.filter).test(entry.path), `${entry.path} should match the filter ${entry.filter}`).toBe(true);
      const result = run(entry, { tag: probeTag(entry) });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('relevant=true\n');
    });

    it.each(ENTRIES.map((entry) => [entry.label, entry]))('%s: a changed file the filter does not match means relevant=false', (_label, entry) => {
      expect(new RegExp(entry.filter).test('notes/zz-unrelated.txt')).toBe(false);
      const result = run(entry, { tag: 'unrelated' });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('relevant=false\n');
    });
  });

  describe('a filter grep cannot read stops the job and says which one', () => {
    // Each of these makes grep -E exit 2 (GNU grep and the BSD grep on a Mac alike). The last one ends in a
    // backslash, which would join onto the `|` added after the filter if the filter were not put in brackets.
    const BROKEN = ['^(unclosed', '[a-', 'a\\'];

    it.each(byLabel(DISTINCT))('%s', (_label, entry) => {
      for (const filter of BROKEN) {
        // On a commit no filter matches, the old `if grep` answered "no" and wrote relevant=false.
        const result = run(entry, { tag: 'unrelated', filter });
        expect(result.status, `filter ${filter}: the step must fail\n${result.log}`).not.toBe(0);
        expect(result.written, `filter ${filter}: the step must not write relevant=...`).toBe('');
        expect(result.log, `filter ${filter}: the message must name the filter`).toContain(`The filter: ${filter}`);
        expect(result.log, `filter ${filter}: the message must name the job`).toContain(`job ${entry.job}`);
        expect(result.log).toMatch(/could not read the path filter/);
      }
    });
  });

  describe('everything else the steps did before is unchanged', () => {
    // A change to ci.yml alone: relevant for the steps that keep the
    // self-trigger (and for the matrix step, which has no switch), not for
    // the ones that drop it. The pinned list is SELF_TRIGGER above.
    it.each(byLabel(DISTINCT))('%s: ci.yml alone is relevant exactly when the step keeps the self-trigger, whatever the filter says', (_label, entry) => {
      const keeps = (entry.step.env.WORKFLOW_SELF_TRIGGER ?? 'true') === 'true';
      const result = run(entry, { tag: 'workflow', filter: '^zz-nothing-matches-this$' });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe(`relevant=${keeps}\n`);
    });

    // The switch takes ci.yml out of the list and nothing else: ci.yml beside
    // a file the filter matches is still relevant for every step.
    it.each(ENTRIES.filter((entry) => entry.path).map((entry) => [entry.label, entry]))('%s: ci.yml beside a matching file is relevant, switch or no switch', (_label, entry) => {
      const result = run(entry, { tag: `workflow-plus-${ENTRIES.indexOf(entry)}` });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('relevant=true\n');
    });

    it.each(byLabel(DISTINCT))('%s: a base commit that cannot be fetched means run everything', (_label, entry) => {
      const result = run(entry, { tag: 'unrelated', base: '0'.repeat(40) });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('relevant=true\n');
      expect(result.log).toContain('could not compute the diff');
    });

    // A merge queue entry (merge_group) is diffed like a pull request: a job
    // is skipped only when none of the queued changes touch its files.
    it.each(ENTRIES.map((entry) => [entry.label, entry]))('%s: a merge queue entry is diffed like a pull request', (_label, entry) => {
      const unrelated = run(entry, { tag: 'unrelated', event: 'merge_group' });
      expect(unrelated.status, unrelated.log).toBe(0);
      expect(unrelated.written).toBe('relevant=false\n');
      const matching = run(entry, { tag: probeTag(entry), event: 'merge_group' });
      expect(matching.status, matching.log).toBe(0);
      expect(matching.written).toBe('relevant=true\n');
    });

  });

  // A push to `main` (a merge) is judged by what that push changed (owner
  // decision 2026-12-30). Until then every filter answered yes on a push, so
  // these are new answers, written out here and not compared with the old
  // shell. On a push the pull request's base is empty, as on the runner:
  // only BEFORE_SHA, the commit main was on before the push, can be the base.
  // In this group the CI run on that commit was green (PREVIOUS_RUN_GREEN is
  // 'true'); the group after it is what happens when it was not.
  describe('a push to main runs the jobs for what it changed (owner decision 2026-12-30)', () => {
    const push = (entry, options) => run(entry, { event: 'push', base: '', before: baseSha, previous: 'true', ...options });
    const answerFor = (entry, path) => `relevant=${new RegExp(entry.filter).test(path)}\n`;

    it('a push that changed only a docs page runs the jobs whose filter names that page, and no other', () => {
      const answers = ENTRIES.map((entry) => {
        const result = push(entry, { tag: 'docs-page' });
        expect(result.status, result.log).toBe(0);
        expect(result.written, entry.label).toBe(answerFor(entry, DOCS_PAGE));
        return result.written;
      });
      // Both answers occur, so the test cannot pass by every step saying the same thing.
      expect(new Set(answers)).toEqual(new Set(['relevant=true\n', 'relevant=false\n']));
    }, LOOP_TIMEOUT);

    it('a push that changed only a functions file runs the functions row and not the frontend row', () => {
      for (const entry of ENTRIES) {
        const result = push(entry, { tag: 'functions-first' });
        expect(result.status, result.log).toBe(0);
        expect(result.written, entry.label).toBe(answerFor(entry, 'functions/zz-probe.txt'));
      }
      const written = (id) => push(ENTRIES.find((entry) => entry.step.id === id), { tag: 'functions-first' }).written;
      expect(written('functions')).toBe('relevant=true\n');
      expect(written('frontend')).toBe('relevant=false\n');
    }, LOOP_TIMEOUT);

    it('a push that carries several commits is compared with where main was before all of them', () => {
      const functions = ENTRIES.find((entry) => entry.step.id === 'functions');
      const frontend = ENTRIES.find((entry) => entry.step.id === 'frontend');
      // Both commits arrive in one push: the functions change is seen, though the last commit holds none.
      expect(push(functions, { tag: 'functions-then-note' }).written).toBe('relevant=true\n');
      expect(push(frontend, { tag: 'functions-then-note' }).written).toBe('relevant=false\n');
      // The same head pushed on its own, after the first commit was already on main: only the note changed.
      expect(push(functions, { tag: 'functions-then-note', before: git('rev-parse', 'functions-first') }).written).toBe('relevant=false\n');
    }, LOOP_TIMEOUT);

    // Fails open: more work, never less. The unknown commit reaches git, which cannot find it.
    it.each([
      ['is all zeros (a new branch)', '0'.repeat(40), 'no earlier commit to compare with'],
      ['is empty', '', 'no earlier commit to compare with'],
      ['is not set at all', undefined, 'no earlier commit to compare with'],
      ['is a name and not a commit id', 'base', 'no earlier commit to compare with'],
      ['is junk that looks like an option', '--output=zz-written-by-git', 'no earlier commit to compare with'],
      ['is a shortened commit id', 'abc1234', 'no earlier commit to compare with'],
      ['is a commit this clone does not have', 'a'.repeat(40), 'could not compute the diff'],
    ])('a push whose earlier commit %s runs everything', (_what, before, message) => {
      for (const entry of ENTRIES) {
        const result = push(entry, { tag: 'unrelated', before });
        expect(result.status, result.log).toBe(0);
        expect(result.written, entry.label).toBe('relevant=true\n');
        expect(result.log).toContain(message);
      }
      expect(existsSync(join(repo, 'zz-written-by-git')), 'the junk value reached git as an option').toBe(false);
    }, LOOP_TIMEOUT);

    it('the pull request base is not used for a push: a base that would say "nothing changed" does not switch a job off', () => {
      for (const entry of ENTRIES) {
        const result = run(entry, { tag: probeTag(entry), event: 'push', base: git('rev-parse', probeTag(entry)), before: baseSha, previous: 'true' });
        expect(result.written, entry.label).toBe('relevant=true\n');
      }
    }, LOOP_TIMEOUT);

    it('ci.yml alone is relevant on a push exactly when the step keeps the self-trigger, as on a pull request', () => {
      for (const entry of ENTRIES) {
        const keeps = (entry.step.env.WORKFLOW_SELF_TRIGGER ?? 'true') === 'true';
        const alone = push(entry, { tag: 'workflow', filter: '^zz-nothing-matches-this$' });
        expect(alone.status, alone.log).toBe(0);
        expect(alone.written, entry.label).toBe(`relevant=${keeps}\n`);
        // Beside a file the filter matches, the switch changes nothing.
        expect(push(entry, { tag: `workflow-plus-${ENTRIES.indexOf(entry)}` }).written, entry.label).toBe('relevant=true\n');
      }
    }, LOOP_TIMEOUT);

    it('a filter grep cannot read fails the step on a push too: it does not pass for "nothing changed"', () => {
      for (const entry of ENTRIES) {
        const result = push(entry, { tag: 'unrelated', filter: '^(unclosed' });
        expect(result.status, result.log).not.toBe(0);
        expect(result.written).toBe('');
        expect(result.log).toContain('The filter: ^(unclosed');
      }
    }, LOOP_TIMEOUT);
  });

  // A merge gets the short run only while the CI run on the commit before it
  // finished green. If an earlier merge broke a job and this merge changed
  // none of that job's files, a short run would skip the job and end green
  // on broken code, and the server deploy's check reads only this run. So
  // anything but a plain 'true' from the lookup step runs everything.
  describe('a push to main runs everything unless the run before it finished green', () => {
    it.each([
      ['said no (the run failed, was cancelled, is still going, was not found, or could not be read)', 'false'],
      ['wrote nothing (the step was skipped or did not finish)', ''],
      ['is not set at all', undefined],
      ['is a word this does not know', 'yes'],
      ['is true in another spelling', 'TRUE'],
    ])('the lookup %s: every step answers yes, on a push that changed nothing it reads', (_what, previous) => {
      for (const entry of ENTRIES) {
        const result = run(entry, { tag: 'unrelated', event: 'push', base: '', before: baseSha, previous });
        expect(result.status, result.log).toBe(0);
        expect(result.written, entry.label).toBe('relevant=true\n');
        expect(result.log).toContain('the CI run on the commit before this push is not known to be green');
      }
    }, LOOP_TIMEOUT);

    it('the same push with the run before it green is judged by what it changed', () => {
      for (const entry of ENTRIES) {
        const result = run(entry, { tag: 'unrelated', event: 'push', base: '', before: baseSha, previous: 'true' });
        expect(result.written, entry.label).toBe('relevant=false\n');
      }
    }, LOOP_TIMEOUT);

    it('a pull request and a merge queue entry never read the lookup: a "no" there changes nothing', () => {
      for (const entry of ENTRIES) {
        for (const event of ['pull_request', 'merge_group']) {
          const result = run(entry, { tag: 'unrelated', event, previous: 'false' });
          expect(result.written, `${entry.label} ${event}`).toBe('relevant=false\n');
        }
      }
    }, LOOP_TIMEOUT);
  });

  // The lookup itself (scripts/ci-previous-run-green.sh), run with bash and a
  // stand-in `gh` on the path, so no request leaves this computer. The
  // stand-in prints the file `answer.json`, fails when a file `fail` exists,
  // sleeps when a file `sleep` holds a number, and writes each call down.
  describe.skipIf(!LOOKUP_TOOLS)('the lookup of the run before a push, run with bash and a stand-in gh', () => {
    const BEFORE = 'c'.repeat(40);
    const pushRun = (status, conclusion, more = {}) => ({ head_sha: BEFORE, event: 'push', head_branch: 'main', status, conclusion, run_number: 1, created_at: '2026-12-30T10:00:00Z', ...more });
    let dir;
    let bin;

    beforeAll(() => {
      dir = `${work}/lookup`;
      bin = `${dir}/bin`;
      mkdirSync(bin, { recursive: true });
      writeFileSync(
        `${bin}/gh`,
        ['#!/usr/bin/env bash', 'echo "$*" >> "$GH_FAKE/calls"', 'if [ -f "$GH_FAKE/sleep" ]; then sleep "$(cat "$GH_FAKE/sleep")"; fi', 'if [ -f "$GH_FAKE/fail" ]; then echo "HTTP 500" >&2; exit 1; fi', 'cat "$GH_FAKE/answer.json"', ''].join('\n'),
        { mode: 0o755 }
      );
    });

    /** Runs the lookup. `answer` is what GitHub would say (an object, or text as it is); `fail` and `sleep` are the stand-in's switches; a `before` or `token` of null is not set at all. */
    function lookup({ answer = { workflow_runs: [] }, before = BEFORE, token = 'stand-in-token', fail = false, sleep, seconds }) {
      for (const name of ['calls', 'fail', 'sleep', 'answer.json']) rmSync(`${dir}/${name}`, { force: true });
      writeFileSync(`${dir}/answer.json`, typeof answer === 'string' ? answer : JSON.stringify(answer));
      if (fail) writeFileSync(`${dir}/fail`, '1');
      if (sleep !== undefined) writeFileSync(`${dir}/sleep`, String(sleep));
      const output = `${outputs}/lookup-${(counter += 1)}.txt`;
      const extra = { ...(before === null ? {} : { BEFORE_SHA: before }), ...(token === null ? {} : { GH_TOKEN: token }), ...(seconds === undefined ? {} : { LOOKUP_SECONDS: String(seconds) }) };
      const result = spawnSync('bash', ['-e', '-c', `bash ${forward(join(REPO, PREVIOUS_SCRIPT))}`], {
        cwd: repo,
        encoding: 'utf8',
        env: cleanEnv({ PATH: `${bin}:${process.env.PATH}`, GH_FAKE: dir, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'example/repo', ...extra }),
      });
      return {
        status: result.status,
        log: `${result.stdout}${result.stderr}`,
        written: existsSync(output) ? readFileSync(output, 'utf8') : '',
        calls: existsSync(`${dir}/calls`) ? readFileSync(`${dir}/calls`, 'utf8').trim().split('\n') : [],
      };
    }

    it('a finished, successful run on the commit before the push answers yes, with one request to the deploy check\'s own route', () => {
      const result = lookup({ answer: { workflow_runs: [pushRun('completed', 'success')] } });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('green=true\n');
      expect(result.log).toContain('finished green');
      expect(result.calls).toHaveLength(1);
      expect(result.calls[0]).toContain(`repos/example/repo/actions/workflows/ci.yml/runs?head_sha=${BEFORE}&event=push&branch=main&per_page=20`);
    });

    it.each([
      ['failed', { workflow_runs: [pushRun('completed', 'failure')] }, 'completed failure'],
      ['was cancelled', { workflow_runs: [pushRun('completed', 'cancelled')] }, 'completed cancelled'],
      ['timed out', { workflow_runs: [pushRun('completed', 'timed_out')] }, 'completed timed_out'],
      ['is still going', { workflow_runs: [pushRun('in_progress', null)] }, 'in_progress none'],
      ['is waiting for a runner', { workflow_runs: [pushRun('queued', null)] }, 'queued none'],
      ['was not found', { workflow_runs: [] }, 'no CI run is listed'],
      ['is listed only for another commit, a pull request or another branch', { workflow_runs: [pushRun('completed', 'success', { head_sha: 'd'.repeat(40) }), pushRun('completed', 'success', { event: 'pull_request' }), pushRun('completed', 'success', { head_branch: 'feature' }), pushRun('completed', 'success', { event: 'schedule' })] }, 'no CI run is listed'],
      ['was green once and its newer run failed', { workflow_runs: [pushRun('completed', 'success'), pushRun('completed', 'failure', { run_number: 2, created_at: '2026-12-30T11:00:00Z' })] }, 'completed failure'],
      ['came back as something that is not JSON', '<html>busy</html>', 'could not be read'],
      ['came back without a list of runs', { message: 'Not Found' }, 'could not be read'],
    ])('a run that %s answers no, and the step still passes', (_what, answer, words) => {
      const result = lookup({ answer });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('green=false\n');
      expect(result.log).toContain(words);
      expect(result.log).toContain('every check runs');
    });

    it('a newer green run of the same commit, after a failed one, answers yes (the run was run again or pushed again)', () => {
      const answer = { workflow_runs: [pushRun('completed', 'failure'), pushRun('completed', 'success', { run_number: 2, created_at: '2026-12-30T11:00:00Z' })] };
      expect(lookup({ answer }).written).toBe('green=true\n');
    });

    it('a request that fails answers no', () => {
      const result = lookup({ answer: { workflow_runs: [pushRun('completed', 'success')] }, fail: true });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('green=false\n');
      expect(result.log).toContain('could not be read from GitHub');
    });

    it('a request that hangs is ended and answers no, and does not hold the job', () => {
      const started = Date.now();
      const result = lookup({ answer: { workflow_runs: [pushRun('completed', 'success')] }, sleep: 20, seconds: 1 });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('green=false\n');
      expect(Date.now() - started).toBeLessThan(15_000);
    }, 30_000);

    it.each([
      ['no token', { token: null }, 'no token'],
      ['an empty token', { token: '' }, 'no token'],
      ['no earlier commit named', { before: null }, 'names no earlier commit'],
      ['an earlier commit of all zeros', { before: '0'.repeat(40) }, 'names no earlier commit'],
      ['an earlier commit that is not a commit id', { before: 'main&event=pull_request' }, 'names no earlier commit'],
    ])('with %s it answers no without asking GitHub at all', (_what, options, words) => {
      const result = lookup({ answer: { workflow_runs: [pushRun('completed', 'success')] }, ...options });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe('green=false\n');
      expect(result.log).toContain(words);
      expect(result.calls).toEqual([]);
    });
  });

  // The nightly full run (`schedule`) and a run started by hand
  // (`workflow_dispatch`) answer yes to every filter, whatever changed and
  // whatever BEFORE_SHA holds: they are what finds a file no filter names.
  describe('the nightly run and a run started by hand run everything', () => {
    it.each(['schedule', 'workflow_dispatch'])('%s: every step answers yes and never reads the filter', (event) => {
      for (const entry of ENTRIES) {
        for (const options of [{}, { before: baseSha, previous: 'true' }, { filter: '^(unclosed' }]) {
          const result = run(entry, { tag: 'unrelated', event, base: '', ...options });
          expect(result.status, result.log).toBe(0);
          expect(result.written, entry.label).toBe('relevant=true\n');
          expect(result.log).toContain('non-pull_request event');
        }
      }
    }, LOOP_TIMEOUT);
  });

  // The shell each step held until 2026-12-30, kept as it was (the two
  // sentences a step printed are the only words that differed from step to
  // step, so they are put in here from the step's own `run:`). Each case is
  // run twice, once with that shell and once with the step as it is now, and
  // the two must agree on everything a later step or a reader can see.
  // The cases are a pull request, a merge queue entry and a run started by
  // hand. A push is left out on purpose: the script now compares it with the
  // commit before it, where the old shell answered yes (the describe above).
  describe('for a pull request and a merge queue entry, each step answers as the shell it held before did', () => {
    const before = readFileSync(join(REPO, 'scripts', 'fixtures', 'ci-detect-step-before.sh'), 'utf8').replace(/\r\n/g, '\n');
    const shellBefore = (entry) => {
      const [, onMatch, onNoMatch] = entry.step.run.match(DETECT_CALL);
      return before.replace('@ON_MATCH@', onMatch).replace('@ON_NO_MATCH@', onNoMatch);
    };
    /** The cases: which commit is the head, and what differs from an ordinary pull request. */
    const cases = (entry) => [
      { name: 'a file the filter matches', tag: probeTag(entry) },
      { name: 'a file no filter matches', tag: 'unrelated' },
      { name: 'ci.yml alone', tag: 'workflow' },
      { name: 'ci.yml alone, switch on', tag: 'workflow', self: 'true' },
      { name: 'ci.yml alone, switch off', tag: 'workflow', self: 'false' },
      { name: 'ci.yml alone, switch not set', tag: 'workflow', self: undefined },
      { name: 'ci.yml alone, switch set to another word', tag: 'workflow', self: 'yes' },
      { name: 'ci.yml beside a matching file', tag: `workflow-plus-${ENTRIES.indexOf(entry)}` },
      { name: 'ci.yml beside a matching file, switch off', tag: `workflow-plus-${ENTRIES.indexOf(entry)}`, self: 'false' },
      { name: 'nothing changed', tag: 'base' },
      { name: 'a base commit that cannot be fetched', tag: 'unrelated', base: '0'.repeat(40) },
      { name: 'no base commit named', tag: 'unrelated', base: '' },
      { name: 'a run started by hand', tag: 'unrelated', event: 'workflow_dispatch' },
      { name: 'the nightly run', tag: 'unrelated', event: 'schedule' },
      { name: 'the nightly run, a broken filter', tag: 'unrelated', event: 'schedule', filter: '^(unclosed' },
      { name: 'a pull request that also carries a commit-before value, which only a push reads', tag: 'unrelated', before: '0'.repeat(40) },
      { name: 'a pull request with a "no" from the lookup step, which only a push reads', tag: 'unrelated', previous: 'false' },
      { name: 'a merge queue entry that also carries a commit-before value', tag: probeTag(entry), event: 'merge_group', before: '0'.repeat(40) },
      { name: 'a merge queue entry, a file the filter matches', tag: probeTag(entry), event: 'merge_group' },
      { name: 'a merge queue entry, a file no filter matches', tag: 'unrelated', event: 'merge_group' },
      { name: 'a filter with an unclosed parenthesis', tag: 'unrelated', filter: '^(unclosed' },
      { name: 'a filter with an unclosed bracket', tag: probeTag(entry), filter: '[a-' },
      { name: 'a filter that ends in a backslash', tag: 'workflow', filter: 'a\\' },
      { name: 'an empty filter', tag: 'unrelated', filter: '' },
    ];

    it('the kept shell is the one the steps held: the diff, the switch, the grep and the three answers', () => {
      for (const line of ['git diff --name-only --no-renames "${BASE_SHA}" HEAD', 'if [ "${WORKFLOW_SELF_TRIGGER:-true}" != "true" ]; then', `grep -qE "(\${FILTER})"'|^\\.github/workflows/ci\\.yml$' <<<"$changed" || status=$?`]) {
        expect(before).toContain(line);
        expect(DETECT_SHELL).toContain(line);
      }
      // It holds the shell itself and does not call the script, or the comparison would be the script with itself.
      expect(before.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n')).not.toContain('ci-what-changed');
    });

    // The kept shell is the yardstick, so it must not move. Its lines that
    // are not comments are held to a SHA-256 digest: editing it together with
    // the script, the same wrong way, would otherwise go unnoticed.
    it('the kept shell has not been edited since it was taken out of the steps', () => {
      const body = before.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
      expect(
        createHash('sha256').update(body).digest('hex'),
        'scripts/fixtures/ci-detect-step-before.sh changed. It is the old shell, kept to compare with; a change of behaviour belongs in the script and in a test of its own.'
      ).toBe(BEFORE_SHELL_SHA256);
    });

    it.each(ENTRIES.map((entry) => [entry.label, entry]))(
      '%s',
      (_label, entry) => {
        expect(entry.path, `no path that matches the filter of "${entry.job}" is named in MATCHING_PATH`).toBeTruthy();
        for (const { name, ...options } of cases(entry)) {
          const was = run(entry, { ...options, shell: shellBefore(entry) });
          const is = run(entry, options);
          expect(is, `${name}: the step must answer as the shell before did`).toEqual(was);
          expect([0, 1], `${name}: exit code ${was.status}`).toContain(was.status);
        }
      },
      120_000
    );
  });

  // 2 (continued). The real change-detection step of each row, then the conditions of the verify steps.
  describe('a pull request that changes only frontend/src/x.test.jsx', () => {
    const matrixEntries = ENTRIES.filter((entry) => entry.row);

    it.each(matrixEntries.map((entry) => [entry.row.name, entry]))('%s: reaches the guard step if and only if it is the scripts row, whatever its filter says', (_name, entry) => {
      const detected = run(entry, { tag: 'frontend-test-only' });
      expect(detected.status, detected.log).toBe(0);
      const relevant = detected.written.trim().replace('relevant=', '');
      expect(['true', 'false']).toContain(relevant);
      const ran = stepsThatRun(entry.row, relevant);
      expect(ran.includes(GUARD_STEP)).toBe(entry.row.name === SCRIPTS_ROW);
      // The row's own tests run exactly when its filter matched the file and
      // the row has a test line (the frontend row has none: its suite is the
      // `frontend-unit` shards, #1545).
      expect(ran.includes('Test')).toBe(relevant === 'true' && entry.row.test !== undefined);
    });
  });

  // 2 (continued). The six row steps and the build step, run together: the
  // matrix the runner would build for a commit, against the one worked out
  // in JavaScript from the same rows and filters (the describe below this
  // block). The build step needs jq and yq, which the runner image ships
  // and a workstation may not; on GitHub Actions both must be there.
  describe('the verify matrix, built with bash (#1545)', () => {
    const build = CHANGES.steps.find((step) => step.name === BUILD_STEP);
    const hasTool = (tool) => spawnSync(tool, ['--version'], { encoding: 'utf8' }).status === 0;
    const toolsReady = hasTool('jq') && hasTool('yq');
    const rowEntries = ENTRIES.filter((entry) => entry.row);

    /** Runs each row's detect step on the commit `tag`, then the build step on their answers; returns what it wrote as `matrix=`. */
    function buildMatrix(tag, event = 'pull_request', before = undefined, previous = undefined) {
      const steps = {};
      for (const entry of rowEntries) {
        const detected = run(entry, { tag, event, before, previous });
        expect(detected.status, detected.log).toBe(0);
        steps[entry.step.id] = { outputs: { relevant: detected.written.trim().replace('relevant=', '') } };
      }
      const output = `${outputs}/matrix-${(counter += 1)}.txt`;
      const result = spawnSync('bash', ['-e', '-c', build.run], {
        cwd: repo,
        encoding: 'utf8',
        env: cleanEnv({ GITHUB_OUTPUT: output, STEPS: JSON.stringify(steps), ROWS: build.env.ROWS }),
      });
      expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
      const written = readFileSync(output, 'utf8');
      const line = written.split('\n').find((candidate) => candidate.startsWith('matrix='));
      expect(line, `no matrix= line in ${written}`).toBeDefined();
      return { matrix: JSON.parse(line.slice('matrix='.length)), log: result.stdout };
    }

    it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions jq and yq are present, so the build step runs here', () => {
      expect(toolsReady).toBe(true);
    });

    it.skipIf(!toolsReady)('a docs-only change builds a matrix of the scripts row alone, with relevant=false', () => {
      const { matrix, log } = buildMatrix('unrelated');
      expect(matrix).toEqual(verifyMatrix(['notes/zz-unrelated.txt'], { rows: ROWS }));
      expect(matrix.include.map((row) => [row.name, row.relevant])).toEqual([[SCRIPTS_ROW, 'false']]);
      expect(log).toContain(`${SCRIPTS_ROW}: relevant=false`);
    });

    it.skipIf(!toolsReady)('a change to one frontend test builds the rows whose filters match it, in their written order, and the scripts row', () => {
      const { matrix } = buildMatrix('frontend-test-only');
      expect(matrix).toEqual(verifyMatrix(['frontend/src/x.test.jsx'], { rows: ROWS }));
      expect(matrix.include[0]).toMatchObject({ name: 'frontend', dir: 'frontend', relevant: 'true', build: 'npm run build' });
      expect(matrix.include[0].test, 'the frontend unit suite runs in the frontend-unit shards, not in the row').toBeUndefined();
      expect(matrix.include.at(-1)).toMatchObject({ name: SCRIPTS_ROW, relevant: 'false' });
      for (const row of matrix.include) expect(Object.keys(row)).not.toContain('id');
    });

    it.skipIf(!toolsReady)('the nightly run builds every row, each relevant, with the functions row on Node.js 26', () => {
      const { matrix } = buildMatrix('unrelated', 'schedule');
      expect(matrix).toEqual(verifyMatrix([], { event: 'schedule', rows: ROWS }));
      expect(matrix.include.map((row) => [row.name, row.relevant])).toEqual(ROWS.map((row) => [row.name, 'true']));
      expect(matrix.include.find((row) => row.name === 'functions (azure)')['node-version']).toBe('26');
    });

    it.skipIf(!toolsReady)('a push to main builds the rows the push changed, as a pull request would, and every row when it names no earlier commit or the run before it was not green', () => {
      const merge = buildMatrix('frontend-test-only', 'push', baseSha, 'true');
      const afterRed = buildMatrix('frontend-test-only', 'push', baseSha, 'false');
      expect(afterRed.matrix.include.map((row) => [row.name, row.relevant])).toEqual(ROWS.map((row) => [row.name, 'true']));
      expect(merge.matrix).toEqual(verifyMatrix(['frontend/src/x.test.jsx'], { event: 'push', rows: ROWS }));
      expect(merge.matrix).toEqual(buildMatrix('frontend-test-only').matrix);
      const unknown = buildMatrix('unrelated', 'push', '0'.repeat(40), 'true');
      expect(unknown.matrix.include.map((row) => [row.name, row.relevant])).toEqual(ROWS.map((row) => [row.name, 'true']));
    });

    it.skipIf(!toolsReady)('a row whose detect step wrote no answer fails the build step and names the row', () => {
      const output = `${outputs}/matrix-${(counter += 1)}.txt`;
      const steps = Object.fromEntries(rowEntries.map((entry) => [entry.step.id, { outputs: { relevant: 'true' } }]));
      delete steps.edge;
      const result = spawnSync('bash', ['-e', '-c', build.run], {
        cwd: repo,
        encoding: 'utf8',
        env: cleanEnv({ GITHUB_OUTPUT: output, STEPS: JSON.stringify(steps), ROWS: build.env.ROWS }),
      });
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('edge (availability probe)');
      expect(existsSync(output) ? readFileSync(output, 'utf8') : '').not.toContain('matrix=');
    });
  });
});

// ---------------------------------------------------------------------------
// 1 (continued). The verify matrix, worked out from the rows and filters.
// ---------------------------------------------------------------------------
// What the `changes` job's build step puts in the verify matrix for a pull
// request, read from ci.yml's own rows and filters (#1545, the third pull
// request). Until then every row started a runner on every pull request and
// the ones whose files had not changed exited after a few seconds (five on
// the docs-only #1555). A row left out of the matrix starts no runner.
describe('the verify matrix holds only the rows whose files changed (#1545)', () => {
  const names = (files, options) => verifyMatrix(files, { rows: ROWS, ...options }).include.map((row) => `${row.name}=${row.relevant}`);

  it('a docs-only change: the scripts row alone, relevant=false, for the guards it runs on every pull request', () => {
    expect(names(['MEMORY.md'])).toEqual([`${SCRIPTS_ROW}=false`]);
    expect(names(['docs/runbooks/required-checks.md', 'CHANGELOG.md'])).toEqual([`${SCRIPTS_ROW}=true`]); // CHANGELOG.md is read by a scripts test
    // A changelog entry file: two scans that read every tracked file pass over CHANGELOG.md but not changelog.d/.
    expect(names(['changelog.d/fix-login-redirect.fixed.md'])).toEqual([`${SCRIPTS_ROW}=true`]);
  });

  it('a frontend-only change: the frontend row, and the scripts row for its guards', () => {
    // frontend/e2e/ is the browser suites: no other row's filter names it.
    expect(names(['frontend/e2e/zz.spec.js'])).toEqual(['frontend=true', `${SCRIPTS_ROW}=false`]);
    // frontend/src/ also runs the functions row: the Doc Vault no-leak test
    // in functions/ reads every source file there (#1414), as the functions
    // filter's comment says. That is the filter being right, not a stray row.
    expect(names(['frontend/src/x.jsx'])).toEqual(['frontend=true', 'functions (azure)=true', `${SCRIPTS_ROW}=false`]);
  });

  it('a scripts or workflow change: the scripts row, relevant', () => {
    expect(names(['.github/workflows/zz-other.yml'])).toEqual([`${SCRIPTS_ROW}=true`]);
    // scripts/ also runs the functions row, for the same no-leak test.
    expect(names(['scripts/zz.mjs'])).toEqual(['functions (azure)=true', `${SCRIPTS_ROW}=true`]);
  });

  it('the other rows: each on its own folder', () => {
    expect(names(['vps-agent/lib/zz.js'])).toEqual([`${SCRIPTS_ROW}=false`, 'vps-agent=true']);
    expect(names(['edge/availability-probe/zz.js'])).toEqual([`${SCRIPTS_ROW}=false`, 'edge (availability probe)=true']);
    expect(names(['agentic-worker/lib/zz.js'])).toEqual([`${SCRIPTS_ROW}=false`, 'agentic-worker=true']);
  });

  it('a change to ci.yml, the nightly run and a run started by hand run every row; a push to main is judged like a pull request', () => {
    const all = ROWS.map((row) => `${row.name}=true`);
    expect(names(['.github/workflows/ci.yml'])).toEqual(all);
    expect(names(['MEMORY.md'], { event: 'schedule' })).toEqual(all);
    expect(names(['MEMORY.md'], { event: 'workflow_dispatch' })).toEqual(all);
    expect(names(['MEMORY.md'], { event: 'push' })).toEqual([`${SCRIPTS_ROW}=false`]);
    expect(names(['vps-agent/lib/zz.js'], { event: 'push' })).toEqual(names(['vps-agent/lib/zz.js']));
    expect(names(['.github/workflows/ci.yml'], { event: 'push' })).toEqual(all);
  });

  it('a row carries what the verify steps read and nothing the build step keeps to itself', () => {
    const { include } = verifyMatrix(['.github/workflows/ci.yml'], { rows: ROWS });
    for (const row of include) {
      expect(Object.keys(row)).toEqual(expect.arrayContaining(['name', 'dir', 'relevant']));
      expect(Object.keys(row)).not.toContain('id');
      expect(Object.keys(row)).not.toContain('always');
      expect(Object.keys(row)).not.toContain('filter');
    }
    expect(include.find((row) => row.name === 'functions (azure)')['node-version']).toBe('26');
    const frontend = include.find((row) => row.name === 'frontend');
    expect(frontend).toMatchObject({ lint: 'npm run lint', format: 'npm run format:check', validate: 'npm run validate:routes', build: 'npm run build' });
    // Since #1545's fourth pull request the unit suite is the two shards of
    // the `frontend-unit` job (tested below), so the row has no test line and
    // its Test step is skipped; a `test:` here would run the suite a third time.
    expect(frontend.test).toBeUndefined();
    expect(include.find((row) => row.name === 'functions (azure)').test).toBe('npm run test:coverage');
  });

  it('the verify steps read matrix.relevant, and no step reads the detect step that is gone', () => {
    const conditions = VERIFY.steps.map((step) => step.if ?? '');
    expect(conditions.filter((condition) => condition.includes("matrix.relevant == 'true'")).length).toBeGreaterThanOrEqual(7);
    expect(conditions.some((condition) => /steps\.changes/.test(condition))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 1 (continued). The two suites that set a frontend pull request's time run
// as two shards each (#1545, the fourth pull request).
// ---------------------------------------------------------------------------
// On the frontend-only #1557 the `frontend` row took 280 s (its vitest run
// 192 s) and `e2e (playwright)` 247 s (the browser suites 195 s), 302 s from
// push to green against a target of 240 s. Each suite now runs as two shards
// on two runners. The unit shards write blob reports, which one merge job
// joins so the coverage thresholds (the ratchet of #1549) are checked once,
// on the whole suite: a shard alone would always be under them. The shape
// is held here so a later edit cannot quietly put the suite back in the row,
// drop a shard, or lose the merge the ratchet depends on.
describe('the frontend unit suite and the browser suites run as two shards each (#1545)', () => {
  const unit = JOBS.find((job) => job.key === 'frontend-unit');
  const merge = JOBS.find((job) => job.key === 'frontend-unit-merge');
  const e2e = JOBS.find((job) => job.key === 'e2e');
  const coverage = JOBS.find((job) => job.key === 'coverage');
  const gateNeeds = JOBS.find((job) => job.key === 'gate').lines.find((line) => /^ {4}needs:/.test(line));
  /** The job's matrix `shard:` line, as written. */
  const shards = (job) => job.lines.find((line) => /^ {8}shard:/.test(line))?.trim();

  it('the unit shards run on the frontend row answer, two of them, each writing a blob with coverage and keeping it', () => {
    expect(unit, 'ci.yml has no frontend-unit job').toBeDefined();
    expect(unit.lines).toContain('    needs: changes');
    expect(unit.lines).toContain("    if: needs.changes.outputs.frontend == 'true'");
    expect(shards(unit)).toBe('shard: [1, 2]');
    expect(unit.lines).toContain('      fail-fast: false');
    const test = unit.steps.find((step) => step.run?.includes('test:shard'));
    expect(test.env.SHARD).toBe('${{ matrix.shard }}');
    expect(test.run).toBe('npm run test:shard -- --shard="${SHARD}/2"');
    // The script holds the flags: coverage into a blob, and every threshold
    // off for the shard, because vitest checks a shard's coverage like any
    // other run's and half a suite is always under the ratchet. The blob
    // reporter alone prints no test names, so a red shard said only "exit 1"
    // (#1679): `dot` names each failing test in the job log,
    // `github-actions` marks it on the pull request (naming any reporter
    // drops vitest's default one, which did that), and `--silent=passed-only`
    // keeps passing tests' console output out of the log.
    const scripts = JSON.parse(readFileSync(join(REPO, 'frontend', 'package.json'), 'utf8')).scripts;
    expect(scripts['test:shard']).toBe(
      'vitest run --coverage --reporter=blob --reporter=dot --reporter=github-actions --silent=passed-only --coverage.thresholds.autoUpdate=false --coverage.thresholds.lines=0 --coverage.thresholds.functions=0 --coverage.thresholds.statements=0 --coverage.thresholds.branches=0 --testTimeout=30000 --hookTimeout=60000'
    );
    expect(scripts['test:merge']).toBe('vitest run --merge-reports --coverage');
    const keep = unit.steps.find((step) => step.name === 'Keep the blob report for the merge');
    // Kept when the tests failed too, so a red shard's results can still be
    // downloaded and read (#1679).
    expect(keep.lines).toContain('        if: ${{ !cancelled() }}');
    expect(keep.lines).toContain('          name: vitest-blob-${{ matrix.shard }}');
    expect(keep.lines).toContain('          path: frontend/.vitest/blob/');
    expect(keep.lines).toContain('          if-no-files-found: error');
    // The row itself no longer runs the suite: the frontend-only rule above
    // holds the row's `test:` line to undefined.
    expect(ROWS.find((row) => row.name === 'frontend').test).toBeUndefined();
  });

  it('one merge job joins the blobs with coverage, after the shards and with no `if:` of its own, and keeps the merged lcov on main', () => {
    expect(merge, 'ci.yml has no frontend-unit-merge job').toBeDefined();
    expect(merge.lines).toContain('    needs: frontend-unit');
    // No `if:`: GitHub skips the job when the shards were skipped (no
    // frontend change) or failed, and `gate` reads the shards' own result.
    expect(merge.lines.filter((line) => /^ {4}if:/.test(line))).toEqual([]);
    const download = merge.steps.find((step) => /^actions\/download-artifact@/.test(step.uses ?? ''));
    expect(download.lines).toContain('          pattern: vitest-blob-*');
    expect(download.lines).toContain('          merge-multiple: true');
    expect(download.lines).toContain('          path: frontend/.vitest/blob');
    const run = merge.steps.find((step) => step.run?.includes('test:merge'));
    expect(run.run).toBe('npm run test:merge');
    expect(merge.steps.indexOf(download)).toBeLessThan(merge.steps.indexOf(run));
    const keep = merge.steps.find((step) => step.name === 'Keep the coverage report for the Qlty upload');
    // On main, and never for a pull request or a merge queue entry: a merge, the nightly run, a run started by hand there.
    const ON_MAIN = "github.ref == 'refs/heads/main' && github.event_name != 'pull_request' && github.event_name != 'merge_group'";
    expect(keep.if).toBe(ON_MAIN);
    expect(keep.lines).toContain('          name: coverage-frontend');
    expect(keep.lines).toContain('          path: frontend/coverage/lcov.info');
    // The verify matrix keeps only the functions report now; the coverage
    // job downloads both by the same `coverage-*` pattern and needs the merge.
    const verifyKeep = VERIFY.steps.find((step) => step.name === 'Keep the coverage report for the Qlty upload');
    expect(verifyKeep.if).toBe(`${ON_MAIN} && matrix.name == 'functions (azure)'`);
    // The upload itself: on main, and only when both reports were made in
    // this run. Since 2026-12-30 a merge runs the jobs for what it changed,
    // and half a report would read at Qlty as a drop in coverage.
    expect(coverage.lines).toContain('    needs: [changes, verify, frontend-unit-merge]');
    expect(coverage.lines).toContain(`    if: ${ON_MAIN} && needs.changes.outputs.frontend == 'true' && needs.changes.outputs.functions == 'true'`);
    expect(coverage.steps.find((step) => /^actions\/download-artifact@/.test(step.uses ?? '')).lines).toContain('          pattern: coverage-*');
  });

  it('the browser suites run as two Playwright shards on the same `e2e` answer, each keeping its own report on failure', () => {
    expect(e2e.lines).toContain("    if: needs.changes.outputs.e2e == 'true'");
    expect(shards(e2e)).toBe('shard: [1, 2]');
    expect(e2e.lines).toContain('      fail-fast: false');
    const run = e2e.steps.find((step) => step.name === 'Run the browser suites');
    expect(run.env.SHARD).toBe('${{ matrix.shard }}');
    expect(run.run).toMatch(/^npx playwright test --shard="\$\{SHARD\}\/2" --project=chromium --project=mobile-chrome /);
    const report = e2e.steps.find((step) => step.name === 'Upload the report on failure');
    expect(report.if).toBe('failure()');
    expect(report.lines).toContain('          name: playwright-report-shard-${{ matrix.shard }}');
  });

  it('the gate needs both unit jobs (a skipped shard counts as skipped, a failed one fails the gate)', () => {
    for (const key of ['frontend-unit', 'frontend-unit-merge', 'e2e']) expect(gateNeeds).toMatch(new RegExp(`[\\[, ]${key}[,\\]]`));
  });
});

// ---------------------------------------------------------------------------
// 2. The guard runs on every pull request.
// ---------------------------------------------------------------------------
describe('the path-filter guard runs on every pull request (#1428)', () => {
  const guard = VERIFY.steps.find((step) => step.name === GUARD_STEP);

  it('has a step for it, once, running only the guard test, from the scripts folder', () => {
    expect(VERIFY.steps.filter((step) => step.name === GUARD_STEP)).toHaveLength(1);
    expect(guard.run).toBe('npx vitest run ci-filters.test.mjs');
    expect(existsSync(join(REPO, 'scripts', 'ci-filters.test.mjs'))).toBe(true);
    expect(guard['working-directory'], 'the step must use the job default, the matrix row folder').toBeUndefined();
    expect(scriptsRow.dir).toBe('scripts');
  });

  it('is outside the filter: its condition is the row alone and never reads what change detection wrote', () => {
    // The point of the step. Gated on the filter it would skip the pull request
    // that changed only a frontend test, which is the one that needs it.
    expect(guard.if).toBe(`matrix.name == '${SCRIPTS_ROW}'`);
    expect(guard.if).not.toMatch(/steps\.changes|relevant/);
  });

  it('has Node.js set up and the packages installed before it, on every pull request', () => {
    const node = VERIFY.steps.find((step) => step.name === 'Set up Node.js');
    const install = VERIFY.steps.find((step) => step.name === 'Install (lockfile-strict)');
    expect(install.run).toBe('npm ci');
    for (const step of [node, install]) {
      expect(step.if, `${step.name} must run for the scripts row whatever change detection says`).toContain(`matrix.name == '${SCRIPTS_ROW}'`);
      expect(VERIFY.steps.indexOf(step)).toBeLessThan(VERIFY.steps.indexOf(guard));
    }
  });

  it('cannot be switched off from outside: the job has no `if`, its matrix always holds the scripts row, and the pull_request trigger has no path, branch or type filter', () => {
    expect(VERIFY.lines.filter((line) => /^ {4}if:/.test(line))).toEqual([]);
    // Since #1545's third pull request the matrix is built by the `changes`
    // job from the rows whose files changed. The scripts row says
    // `always: true`, so the list is never empty and the job needs no `if:`
    // of its own; a pull request that changes nothing the row's filter
    // matches still gets the row, with relevant=false (#1428).
    expect(ROWS.filter((row) => row.always).map((row) => row.name)).toEqual([SCRIPTS_ROW]);
    expect(verifyMatrix(['notes/zz-unrelated.txt'], { rows: ROWS }).include.map((row) => [row.name, row.relevant])).toEqual([[SCRIPTS_ROW, 'false']]);
    // `pull_request:` stands alone on its line and nothing is nested under it (no `paths:`, `branches:` or
    // `types:`): the line after it is the next trigger. The `push:` trigger beside it may have its own `branches:`.
    const lines = CI.slice(CI.indexOf('\non:\n') + 1, CI.indexOf('\npermissions:')).split('\n');
    const at = lines.findIndex((line) => /^ {2}pull_request:\s*$/.test(line));
    expect(at, 'the workflow has no pull_request trigger written as a bare `pull_request:`').toBeGreaterThan(-1);
    expect(lines[at + 1], 'something is nested under pull_request:').toMatch(/^ {2}push:/);
  });

  it('is enforced: nothing lets the step, or the job, fail without failing the check, and no `shell:` changes how a step is run', () => {
    // `continue-on-error` would turn a failing guard into a green check.
    expect(guard['continue-on-error'], 'the guard step must not continue on error').toBeUndefined();
    expect(VERIFY.lines.filter((line) => /^ {4}continue-on-error:/.test(line)), 'the verify job must not continue on error').toEqual([]);
    // The shell tests above run each step's text with `bash -e`, which is what a step with no `shell:` gets on
    // the runner. A `shell:` key at any level (a step, a job's defaults, the workflow's defaults) could change that.
    expect(CI.split('\n').filter((line) => /^\s*(- )?shell:/.test(line)), 'ci.yml sets a shell').toEqual([]);
  });

  it('runs the guard for the scripts row whichever way change detection answered, and for no other row', () => {
    for (const row of ROWS) {
      for (const relevant of ['true', 'false']) {
        expect(stepsThatRun(row, relevant).includes(GUARD_STEP), `${row.name} with relevant=${relevant}`).toBe(row.name === SCRIPTS_ROW);
      }
    }
  });

  it('leaves the scripts row running its whole suite, which includes the guard again, when change detection says it is needed', () => {
    expect(scriptsRow.test).toBe('npm test');
    expect(stepsThatRun(scriptsRow, 'true')).toEqual(['Install (lockfile-strict)', GUARD_STEP, 'Test']);
    expect(stepsThatRun(scriptsRow, 'false')).toEqual(['Install (lockfile-strict)', GUARD_STEP]);
  });
});

// ---------------------------------------------------------------------------
// 3. Every job that runs repository code has a time limit (#1441).
// ---------------------------------------------------------------------------
const WORKFLOWS = join(REPO, '.github', 'workflows');

/**
 * The rule for "runs repository code": the job checks out a repository
 * (`actions/checkout`) and has a `run:` step after that. A shell step after a
 * checkout can run anything the checkout brought in, so it can hang. A job
 * made only of other actions, or one that never checks out, is left out, and
 * every job left out today is named in LEFT_OUT below with the reason.
 */
export function runsRepositoryCode(job) {
  const checkout = job.steps.findIndex((step) => /^actions\/checkout@/.test(step.uses ?? ''));
  return checkout !== -1 && job.steps.slice(checkout + 1).some((step) => step.run !== undefined);
}

/** The job's own `timeout-minutes` as a number, or undefined when it has none (or it is not a plain number). */
export function timeoutMinutes(job) {
  const line = job.lines.find((text) => /^ {4}timeout-minutes:/.test(text));
  if (!line) return undefined;
  const value = line.replace(/^ {4}timeout-minutes:\s*/, '').replace(/\s+#.*$/, '').trim();
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

/**
 * The jobs the rule above does not cover, by `file / job`, each with the
 * reason. The test fails if a job joins or leaves this set without the list
 * changing too, so a job that slips outside the rule is noticed and argued
 * for, not missed.
 */
const LEFT_OUT = new Map([
  ['check-cloud-module-pins.yml / report', 'Never checks out: it holds `issues: write`, so it runs only `gh` and `jq` on the result of the `check` job (#1869). It has its own limit anyway (5 minutes).'],
  ['checks-daily.yml / swa-certificates-issue', 'Never checks out: it holds `issues: write`, so it runs only `gh` and `jq` on the report the `swa-certificates` job hands it (#1929). It has its own limit anyway (5 minutes).'],
  ['ci.yml / coverage', 'Checks out for the repository metadata the upload records, then only downloads artifacts and runs the Qlty action; no shell step runs code from this repository. It has its own limit anyway (10 minutes).'],
  ['ci.yml / gate', 'Never checks out: it only reads the results of the jobs it needs from the `needs` context. It has its own limit anyway (5 minutes).'],
  ['claude.yml / claude', 'Checks out, sets up Node.js, then runs only the Claude Code action; no shell step of this workflow runs code from this repository. It has its own limit anyway (60 minutes).'],
  ['dependency-review.yml / dependency-review', 'Its only step after the checkout is the dependency-review action; there is no shell step that runs code from this repository.'],
  ['docs-pages.yml / deploy', 'Never checks out the repository: it hands the site the build job made to the Pages deploy action, with no shell step.'],
  // The "is the secret set?" jobs (#1618): a job's `if:` cannot read
  // `secrets`, so each of these reads one client-id secret into env, answers
  // true for the Azure job that needs it, and fails when the secret is empty.
  ...['monitor-functions-registered.yml', 'monitor-unresolved-secrets.yml', 'publish-content-manifest.yml', 'remove-ci-access-windows.yml', 'checks-weekly.yml'].map((file) => [
    `${file} / armed`,
    'Never checks out: its one shell step only tests whether a client-id secret is set, and holds no permission. It has its own limit anyway (2 minutes).',
  ]),
]);

/** GitHub-hosted runners stop a job after six hours whatever it asks for; Copilot's setup job allows at most 59 minutes. */
const MAX_MINUTES = 360;
const COPILOT_MAX_MINUTES = 59;

describe('every job that runs repository code has a time limit (#1441)', () => {
  const FILES = readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  const JOBS_BY_FILE = FILES.map((name) => [name, parseJobs(readFileSync(join(WORKFLOWS, name), 'utf8').replace(/\r\n/g, '\n'))]);
  const ALL = JOBS_BY_FILE.flatMap(([name, jobs]) => jobs.map((job) => ({ label: `${name} / ${job.key}`, name, job })));

  it('finds the workflow files and their jobs (a quiet read would make the checks below pass for nothing)', () => {
    expect(FILES.length).toBeGreaterThan(20);
    for (const [name, jobs] of JOBS_BY_FILE) expect(jobs.length, `${name} has no jobs the parser can see`).toBeGreaterThan(0);
    expect(ALL.filter(({ job }) => runsRepositoryCode(job)).length).toBeGreaterThan(30);
  });

  it('reads the rule the way it is written', () => {
    const job = (steps, lines = []) => ({ steps, lines });
    const checkout = { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1' };
    expect(runsRepositoryCode(job([checkout, { run: 'npm test' }]))).toBe(true);
    expect(runsRepositoryCode(job([checkout, { uses: 'actions/setup-node@x' }, { run: 'npm ci' }]))).toBe(true);
    expect(runsRepositoryCode(job([checkout, { uses: 'actions/dependency-review-action@x' }]))).toBe(false);
    expect(runsRepositoryCode(job([{ run: 'curl -fsS https://example.invalid' }]))).toBe(false);
    expect(runsRepositoryCode(job([{ run: 'echo before' }, checkout]))).toBe(false);
    expect(timeoutMinutes(job([], ['    runs-on: ubuntu-26.04', '    timeout-minutes: 20 # slowest 3 min']))).toBe(20);
    expect(timeoutMinutes(job([], ['    # timeout-minutes: 20', '        timeout-minutes: 5']))).toBeUndefined();
    expect(timeoutMinutes(job([], ['    timeout-minutes: ${{ matrix.limit }}']))).toBeNaN();
  });

  it.each(ALL.filter(({ job }) => runsRepositoryCode(job)).map(({ label, name, job }) => [label, name, job]))(
    '%s has a timeout-minutes of its own',
    (label, name, job) => {
      const minutes = timeoutMinutes(job);
      expect(
        minutes,
        `${label} checks out the repository and runs a shell step, but has no \`timeout-minutes:\` on the job. Without one a stuck step ` +
          'holds the runner for GitHub\'s default of six hours and the check shows "pending" instead of failing. Add `timeout-minutes:` under ' +
          '`runs-on:`, a few times the slowest normal run of the job (look it up in the Actions tab first), as a plain number.'
      ).toBeDefined();
      expect(Number.isInteger(minutes) && minutes > 0, `${label}: timeout-minutes must be a plain whole number of minutes`).toBe(true);
      const cap = name === 'copilot-setup-steps.yml' ? COPILOT_MAX_MINUTES : MAX_MINUTES;
      expect(minutes, `${label}: ${minutes} minutes is more than the ${cap} allowed, so it would not be the limit that applies`).toBeLessThanOrEqual(cap);
    }
  );

  it('leaves out exactly the jobs listed with a reason (a job slipping outside the rule is noticed)', () => {
    const outside = ALL.filter(({ job }) => !runsRepositoryCode(job)).map(({ label }) => label).sort();
    expect(outside).toEqual([...LEFT_OUT.keys()].sort());
    for (const [label, why] of LEFT_OUT) expect(why.length, `${label} needs a reason`).toBeGreaterThan(40);
  });
});

// ---------------------------------------------------------------------------
// 3b. A job that opens a firewall window reaches its close steps before its own limit (#1441).
// ---------------------------------------------------------------------------
/**
 * Some jobs add a temporary allow rule for the runner in Azure (a "window":
 * the storage firewall, the SCM site, the site itself) and remove it in a
 * later step that runs with `always()`. If the job's own `timeout-minutes`
 * ran out while a window was open, GitHub would cancel the job, and its
 * documentation does not promise the close step gets to finish then (see the
 * pull request for #1441). A step's own `timeout-minutes` is different: it
 * fails that one step and the job carries on, so the `always()` steps run as
 * after any failure.
 *
 * So in such a job, every step up to and including the last close step has a
 * limit of its own, and those limits add up to less than the job's limit with
 * WINDOW_MARGIN minutes to spare (for setting up the job and the steps GitHub
 * adds). Then a stuck step is stopped by its own limit, never by the job's,
 * and the windows are closed before the job's clock can run out.
 *
 * Each step that adds a rule also writes the output its close step needs
 * (the rule's name, or the runner's address) BEFORE the add, and each close
 * step checks the rule is there before removing it. Otherwise an add that
 * succeeded in Azure and then hung until the step's limit stopped it would
 * leave the rule with no close step to remove it.
 */
const WINDOW_MARGIN = 5;
const isWindowClose = (step) => /\bclose\b.*\bwindow\b/i.test(step.name ?? '') && /\balways\(\)/.test(step.if ?? '');
/** A shell line that adds an allow rule in Azure: the thing a window-close step must undo. */
const OPENS_A_RULE = /\baz\s+(?:functionapp\s+config\s+access-restriction|storage\s+account\s+network-rule)\s+add\b/;

const REMOVES_A_RULE = /\baz\s+(?:functionapp\s+config\s+access-restriction|storage\s+account\s+network-rule)\s+remove\b/;
const LOOKS_FOR_A_RULE = /\baz\s+(?:functionapp\s+config\s+access-restriction\s+show|storage\s+account\s+network-rule\s+list)\b/;

/** Whether a step's shell writes to $GITHUB_OUTPUT on a line before its first `az … add` line. */
export function firstOutputBeforeAdd(run) {
  const lines = String(run).split('\n');
  const add = lines.findIndex((line) => OPENS_A_RULE.test(line));
  const output = lines.findIndex((line) => !/^\s*#/.test(line) && /\$\{?GITHUB_OUTPUT\b/.test(line));
  return add !== -1 && output !== -1 && output < add;
}

/** A step's own `timeout-minutes` as a number, or undefined; NaN when it is not a plain whole number. */
export function stepTimeoutMinutes(step) {
  const raw = step['timeout-minutes'];
  if (raw === undefined) return undefined;
  const value = raw.replace(/\s+#.*$/, '').trim();
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

describe('a job that opens a firewall window closes it before its own limit can run out (#1441)', () => {
  const FILES = readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  const ALL = FILES.flatMap((name) =>
    parseJobs(readFileSync(join(WORKFLOWS, name), 'utf8').replace(/\r\n/g, '\n')).map((job) => ({ label: `${name} / ${job.key}`, job }))
  );
  const WINDOWED = ALL.filter(({ job }) => job.steps.some(isWindowClose));

  it('finds the jobs that open windows (a quiet read would make the checks below pass for nothing)', () => {
    const labels = WINDOWED.map(({ label }) => label);
    expect(labels).toContain('deploy-functions.yml / deploy');
    expect(labels).toContain('publish-content-manifest.yml / build');
    expect(stepTimeoutMinutes({ 'timeout-minutes': '3 # slowest 48 s' })).toBe(3);
    expect(stepTimeoutMinutes({})).toBeUndefined();
    expect(stepTimeoutMinutes({ 'timeout-minutes': '${{ env.LIMIT }}' })).toBeNaN();
  });

  it('every step that adds an allow rule in Azure is in a job with an always() close step', () => {
    const openers = ALL.flatMap(({ label, job }) => job.steps.filter((step) => OPENS_A_RULE.test(step.run ?? '')).map((step) => ({ label, job, step })));
    expect(openers.length, 'no step that adds an allow rule was found, so this check would pass for nothing').toBeGreaterThan(3);
    for (const { label, job, step } of openers) {
      const after = job.steps.slice(job.steps.indexOf(step) + 1);
      expect(after.some(isWindowClose), `${label}: "${step.name}" adds an allow rule, but no later step named "Close … window" runs with always()`).toBe(true);
    }
  });

  // The close step runs only when the open step's output is set. If the step
  // wrote it after the add, an add that succeeded in Azure and then hung until
  // the step's limit stopped it would leave the rule with nothing to remove it.
  it('every step that adds an allow rule writes its output (what the close step needs) before the add', () => {
    for (const { label, job } of ALL) {
      for (const step of job.steps.filter((candidate) => OPENS_A_RULE.test(candidate.run ?? ''))) {
        expect(firstOutputBeforeAdd(step.run), `${label}: "${step.name}" must write to $GITHUB_OUTPUT before its \`az … add\` line`).toBe(true);
      }
    }
  });

  it('every close step checks that the rule is there before it removes it, so a rule that was never added is not an error', () => {
    const closes = WINDOWED.flatMap(({ label, job }) => job.steps.filter(isWindowClose).map((step) => ({ label, step })));
    expect(closes.length).toBeGreaterThan(3);
    for (const { label, step } of closes) {
      const lines = step.run.split('\n');
      const remove = lines.findIndex((line) => REMOVES_A_RULE.test(line));
      if (remove === -1) continue;
      const check = lines.findIndex((line) => LOOKS_FOR_A_RULE.test(line));
      expect(check !== -1 && check < remove, `${label}: "${step.name}" removes a rule without first checking it is there`).toBe(true);
    }
  });

  it('the order check fails on the old order, where the output was written after the add', () => {
    const old = ['RULE="ci-manifest-${GITHUB_RUN_ID}"', 'az functionapp config access-restriction add \\', '  --rule-name "$RULE" --output none', 'echo "rule_name=${RULE}" >> "$GITHUB_OUTPUT"'].join('\n');
    const fixed = ['RULE="ci-manifest-${GITHUB_RUN_ID}"', 'echo "rule_name=${RULE}" >> "$GITHUB_OUTPUT"', 'az functionapp config access-restriction add \\', '  --rule-name "$RULE" --output none'].join('\n');
    expect(firstOutputBeforeAdd(old)).toBe(false);
    expect(firstOutputBeforeAdd(fixed)).toBe(true);
    expect(firstOutputBeforeAdd('az storage account network-rule add --ip-address "$IP"')).toBe(false);
  });

  it.each(WINDOWED.map(({ label, job }) => [label, job]))('%s: every step up to the last close has a limit, and they fit inside the job limit', (label, job) => {
    const jobLimit = timeoutMinutes(job);
    expect(Number.isInteger(jobLimit), `${label} needs a plain job timeout-minutes`).toBe(true);
    const lastClose = job.steps.findLastIndex(isWindowClose);
    const bounded = job.steps.slice(0, lastClose + 1);
    const missing = bounded.filter((step) => !Number.isInteger(stepTimeoutMinutes(step)) || stepTimeoutMinutes(step) < 1).map((step) => step.name);
    expect(
      missing,
      `${label}: these steps run before the last window is closed but have no timeout-minutes of their own (a plain whole number). ` +
        'Without one, a stuck step runs until the job limit cancels the job, while a window may still be open.'
    ).toEqual([]);
    const sum = bounded.reduce((total, step) => total + stepTimeoutMinutes(step), 0);
    expect(
      sum,
      `${label}: the step limits up to the last window close add up to ${sum} minutes, which leaves less than ${WINDOW_MARGIN} of the job's ${jobLimit}. ` +
        'Lower a step limit or raise the job limit, so a stuck step is always stopped by its own limit before the job is cancelled.'
    ).toBeLessThanOrEqual(jobLimit - WINDOW_MARGIN);
  });
});

// ---------------------------------------------------------------------------
// 3c. A close step does not give up at the first error (#1441, PR #1462).
// ---------------------------------------------------------------------------
/**
 * GitHub runs a `run:` step with `bash -e`, which stops the step at the first
 * command that fails. In a close step that meant one failed read, or one
 * Deny that Azure refused with 409 Conflict because the open step's update was
 * still running when the step's time limit stopped it, skipped the removal
 * below it and left the window open.
 *
 * So each close step turns `-e` off, sources scripts/lib/window-retry.sh and
 * runs every Azure call through `window_retry`; removes the rule when it cannot
 * read whether it is there; and reads the result back at the end, failing with
 * an error when the window is not closed. The tests below hold that shape as
 * text, and then run each close step's own shell against a stand-in `az` (a
 * small script that keeps the rules in files and fails when told to), with
 * `sleep` replaced so the retries do not wait.
 */
const RETRY_HELPER = join(REPO, 'scripts', 'lib', 'window-retry.sh');
const CLOSE_STEPS = [
  ['deploy-functions.yml', 'deploy', 'Close SCM firewall window'],
  ['deploy-functions.yml', 'deploy', 'Close storage firewall window'],
  ['deploy-functions.yml', 'deploy', 'Close origin firewall window'],
  ['publish-content-manifest.yml', 'build', 'Close origin window'],
];
/** Every workflow's jobs, by file name, read once. */
const JOBS_OF = new Map(
  readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => [name, parseJobs(readFileSync(join(WORKFLOWS, name), 'utf8').replace(/\r\n/g, '\n'))])
);
const closeStep = (file, jobKey, name) =>
  JOBS_OF.get(file)
    ?.find((job) => job.key === jobKey)
    ?.steps.find((step) => step.name === name);

/** The shell functions a step defines (`name() {` on its own line), and every line inside them. */
export function shellFunctions(run) {
  const names = [];
  const inside = new Set();
  let open = -1;
  run.split('\n').forEach((line, i) => {
    const start = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\(\)\s*\{\s*$/);
    if (start && open === -1) {
      names.push(start[1]);
      open = i;
    } else if (open !== -1 && /^\s*\}\s*$/.test(line)) {
      for (let j = open; j <= i; j++) inside.add(j);
      open = -1;
    }
  });
  return { names, inside };
}

/** The pauses of every `window_retry "<pauses>"` call in a step, added up: the longest the step can spend waiting between tries. */
export function retryPauseSeconds(run) {
  return [...run.matchAll(/\bwindow_retry\s+"([\d\s]*)"/g)].reduce((total, [, pauses]) => total + pauses.trim().split(/\s+/).filter(Boolean).reduce((sum, n) => sum + Number(n), 0), 0);
}

describe('a close step does not give up at the first error (#1441): its shape', () => {
  it('finds the close steps, and every window-close step in the workflows is one of them (a new one is noticed)', () => {
    const found = [...JOBS_OF]
      .flatMap(([name, jobs]) => jobs.flatMap((job) => job.steps.filter(isWindowClose).map((step) => `${name} / ${job.key} / ${step.name}`)))
      .sort();
    expect(found).toEqual(CLOSE_STEPS.map((parts) => parts.join(' / ')).sort());
    expect(existsSync(RETRY_HELPER), 'scripts/lib/window-retry.sh is missing').toBe(true);
  });

  it.each(CLOSE_STEPS)('%s / %s / %s turns -e off, sources the retry helper, and calls Azure only through window_retry', (file, jobKey, name) => {
    const step = closeStep(file, jobKey, name);
    expect(step?.run, `${file}: no step named "${name}" in job ${jobKey}`).toBeDefined();
    const lines = step.run.split('\n');
    const code = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.trim() !== '' && !/^\s*#/.test(line));
    expect(code[0]?.line, `${name}: the first line must be \`set +e\` (GitHub runs the step with bash -e)`).toBe('set +e');
    expect(code.some(({ line }) => /^set\s+-[a-z]*e/.test(line.trim())), `${name} turns -e back on`).toBe(false);
    expect(lines, `${name} must source the retry helper`).toContain('. scripts/lib/window-retry.sh');
    expect(step.run.includes('${{'), `${name}: an expression in the shell text would not be expanded by this test`).toBe(false);

    const { names, inside } = shellFunctions(step.run);
    expect(names.length, `${name} defines no Azure functions`).toBeGreaterThan(1);
    // Every `az` call is in a function, and every function is called only through window_retry.
    const bareAz = code.filter(({ line, i }) => !inside.has(i) && /(^|[\s($])az\s/.test(line)).map(({ line }) => line.trim());
    expect(bareAz, `${name}: these lines call az outside a function, so nothing retries them`).toEqual([]);
    for (const fn of names) {
      const uses = code.filter(({ line, i }) => !inside.has(i) && new RegExp(`(^|[\\s($])${fn}(\\s|\\)|$)`).test(line));
      expect(uses.length, `${name}: ${fn} is defined but never called`).toBeGreaterThan(0);
      for (const { line } of uses) expect(line, `${name}: ${fn} is called without window_retry`).toMatch(new RegExp(`window_retry\\s+"[\\d\\s]*"\\s+${fn}\\b`));
    }
  });

  it.each(CLOSE_STEPS)('%s / %s / %s can finish its retries well inside its own time limit', (file, jobKey, name) => {
    const step = closeStep(file, jobKey, name);
    const pauses = retryPauseSeconds(step.run);
    expect(pauses, `${name}: no window_retry pauses found`).toBeGreaterThan(0);
    // Two thirds for pauses leaves the rest for the Azure calls themselves (about 5 to 10 s each).
    expect(pauses, `${name}: ${pauses} s of pauses do not fit two thirds of its ${stepTimeoutMinutes(step)}-minute limit`).toBeLessThanOrEqual((stepTimeoutMinutes(step) * 60 * 2) / 3);
  });

  it('the storage close retries the Deny for longer than the other calls, as that is the one a running update refuses', () => {
    const run = closeStep('deploy-functions.yml', 'deploy', 'Close storage firewall window').run;
    const deny = run.match(/window_retry\s+"([\d\s]*)"\s+deny\b/);
    expect(deny, 'no window_retry … deny line').not.toBeNull();
    expect(retryPauseSeconds(deny[0])).toBeGreaterThanOrEqual(90);
    expect(run.indexOf('window_retry "5 10 20 30 30" deny')).toBeLessThan(run.indexOf('remove_rule && echo'));
  });

  it('reads the helper the way it is written', () => {
    expect(retryPauseSeconds('window_retry "5 10" a\nx=$(window_retry "5 10 20" b)')).toBe(50);
    const { names, inside } = shellFunctions(['f() {', '  az x', '}', 'window_retry "5" f'].join('\n'));
    expect(names).toEqual(['f']);
    expect([...inside]).toEqual([0, 1, 2]);
  });
});

/** The stand-in `az` (scripts/fixtures/fake-az.sh): rules kept in files under $AZ_STATE, every call logged, a kind of call failed while $AZ_STATE/fail-<kind> holds a number above zero. */
const FAKE_AZ = readFileSync(join(REPO, 'scripts', 'fixtures', 'fake-az.sh'), 'utf8');

describe('a close step does not give up at the first error (#1441): run with bash', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash is present, so the tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`a close step does not give up at the first error (#1441): run with bash${SKIPPED}`, () => {
  let work;
  let bin;
  let runs = 0;
  const IP = '203.0.113.7';

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'ci-close-')));
    bin = `${work}/bin`;
    mkdirSync(bin);
    writeFileSync(`${bin}/az`, FAKE_AZ, { mode: 0o755 });
    // No waiting between retries; each pause is written down instead.
    writeFileSync(`${bin}/sleep`, '#!/usr/bin/env bash\nprintf "%s\\n" "$1" >> "$AZ_STATE/sleeps"\n', { mode: 0o755 });
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /**
   * Runs one close step with the window open as `state` says (rules on each list, default actions) and the
   * stand-in told to fail some calls first (`fail`: kind → how many times). Returns the exit code, the
   * output, the az calls in order and the rules left.
   */
  function close(name, { state = {}, fail = {} } = {}) {
    const [file, jobKey] = CLOSE_STEPS.find((parts) => parts[2] === name);
    const step = closeStep(file, jobKey, name);
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    const files = { 'sa-default': 'Allow', 'sa-rules': '', 'scm-default': 'Deny', 'scm-rules': '', 'site-rules': '', calls: '', sleeps: '', ...state };
    for (const [key, value] of Object.entries(files)) writeFileSync(`${dir}/${key}`, value ? `${value}\n` : '');
    for (const [kind, times] of Object.entries(fail)) writeFileSync(`${dir}/fail-${kind}`, `${times}\n`);
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      AZ_STATE: dir,
      APP: 'func-hcw-sample',
      RG: 'rg-hcw-sample',
      SA: 'sthcwsample',
      RUNNER_IP: IP,
      RULE: step.env.RULE ? (file === 'deploy-functions.yml' ? 'ci-deploy-scm-4242' : 'ci-manifest-4242') : '',
      BASELINE: 'Deny',
      GITHUB_RUN_ID: '4242',
    };
    const result = spawnSync('bash', ['-e', '-c', step.run], { cwd: REPO, env, encoding: 'utf8' });
    const read = (key) => readFileSync(`${dir}/${key}`, 'utf8').split('\n').filter(Boolean);
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      calls: read('calls'),
      sleeps: read('sleeps').map(Number),
      left: { sa: read('sa-rules'), scm: read('scm-rules'), site: read('site-rules') },
      saDefault: read('sa-default')[0],
    };
  }

  const removes = (calls) => calls.filter((call) => / remove /.test(call)).length;

  // [step, the state of an open window, where its rule lives, how to read what is left]
  const WINDOWS = [
    ['Close SCM firewall window', { 'scm-rules': 'ci-deploy-scm-4242' }, (r) => r.left.scm],
    ['Close storage firewall window', { 'sa-rules': IP, 'sa-default': 'Allow' }, (r) => r.left.sa],
    ['Close origin firewall window', { 'site-rules': 'cloudflare-0\nci-smoke-4242' }, (r) => r.left.site.filter((n) => n.startsWith('ci-'))],
    ['Close origin window', { 'site-rules': 'cloudflare-0\nci-manifest-4242' }, (r) => r.left.site.filter((n) => n.startsWith('ci-'))],
  ];
  const READ_KIND = { 'Close storage firewall window': 'sa-list' };
  const REMOVE_KIND = { 'Close storage firewall window': 'sa-remove' };

  it.each(WINDOWS)('%s: an open window is closed, and the step says so', (name, state, leftOf) => {
    const result = close(name, { state });
    expect(result.status, result.output).toBe(0);
    expect(leftOf(result)).toEqual([]);
    expect(result.output).toMatch(/window closed/);
    expect(result.sleeps).toEqual([]);
  });

  it.each(WINDOWS)('%s: a rule that was never added is not an error, and nothing is removed', (name) => {
    const result = close(name, { state: name.includes('storage') ? { 'sa-default': 'Allow' } : {} });
    expect(result.status, result.output).toBe(0);
    expect(removes(result.calls)).toBe(0);
    expect(result.output).toMatch(/nothing to remove/);
  });

  // CodeRabbit's second finding on PR #1462: a failed read of whether the rule is there used to stop the step.
  it.each(WINDOWS)('%s: when every read of whether the rule is there fails, it removes the rule anyway', (name, state, leftOf) => {
    const kind = READ_KIND[name] ?? 'ar-show';
    const result = close(name, { state, fail: { [kind]: 3 } });
    expect(result.output).toMatch(/removing it anyway/);
    expect(removes(result.calls)).toBe(1);
    expect(leftOf(result)).toEqual([]);
    expect(result.status, result.output).toBe(0);
  });

  it.each(WINDOWS)('%s: a read that fails once is retried, and the step carries on', (name, state, leftOf) => {
    const kind = READ_KIND[name] ?? 'ar-show';
    const result = close(name, { state, fail: { [kind]: 1 } });
    expect(result.status, result.output).toBe(0);
    expect(result.sleeps[0]).toBe(5);
    expect(leftOf(result)).toEqual([]);
  });

  it.each(WINDOWS)('%s: a removal that keeps failing fails the step loudly, after its retries', (name, state, leftOf) => {
    const kind = REMOVE_KIND[name] ?? 'ar-remove';
    const result = close(name, { state, fail: { [kind]: 99 } });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/::error::/);
    expect(removes(result.calls)).toBe(4);
    expect(leftOf(result).length).toBe(1);
  });

  // CodeRabbit's first finding on PR #1462: a Deny refused while the open step's update was still running.
  it('storage: a Deny refused with 409 while an update is still running is retried, then the rule is removed and both are checked', () => {
    const result = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow' }, fail: { 'sa-update': 3 } });
    expect(result.status, result.output).toBe(0);
    expect(result.saDefault).toBe('Deny');
    expect(result.left.sa).toEqual([]);
    expect(result.sleeps).toEqual([5, 10, 20]);
    expect(result.output).toMatch(/storage account provisioning state: Succeeded/);
    // The Deny updates only: the tag clear at the end is a `storage account update` too (#1463).
    const updates = result.calls.map((call, i) => [call, i]).filter(([call]) => call.startsWith('storage account update') && call.includes('--default-action Deny'));
    expect(updates).toHaveLength(4);
    const firstRemove = result.calls.findIndex((call) => call.startsWith('storage account network-rule remove'));
    expect(updates.at(-1)[1], 'the Deny must come before the rule is removed').toBeLessThan(firstRemove);
  });

  it('storage: a Deny that never succeeds still removes the rule, and fails the step naming the default action', () => {
    const result = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow' }, fail: { 'sa-update': 99 } });
    expect(result.status).toBe(1);
    expect(result.left.sa).toEqual([]);
    expect(result.output).toMatch(/::error::default action is 'Allow' after the window closed, expected Deny/);
    expect(result.calls.filter((call) => call.startsWith('storage account update') && call.includes('--default-action Deny'))).toHaveLength(6);
  });

  // #1463: the open step names the window with a tag on the account, and the close step clears it last.
  it('storage: the tag the open step wrote is cleared after the checks, and a tag that was never written is not an error', () => {
    const tagged = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow', 'sa-tag': `4242 ${IP}` } });
    expect(tagged.status, tagged.output).toBe(0);
    expect(readFileSync(`${work}/run-${runs}/sa-tag`, 'utf8')).toBe('');
    const clear = tagged.calls.findIndex((call) => call.includes('--remove tags.ciwindow'));
    const lastCheck = tagged.calls.map((call, i) => [call, i]).filter(([call]) => call.startsWith('storage account network-rule list') || call.includes('networkRuleSet.defaultAction')).at(-1)[1];
    expect(clear, 'the tag must be cleared after the Deny and rule checks').toBeGreaterThan(lastCheck);
    expect(tagged.calls.filter((call) => call.includes('tags.ciwindow') && call.startsWith('storage account update'))).toHaveLength(1);

    const untagged = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow' } });
    expect(untagged.status, untagged.output).toBe(0);
    expect(untagged.calls.some((call) => call.includes('--remove tags.ciwindow'))).toBe(false);
    expect(untagged.output).not.toMatch(/::warning::could not clear/);
  });

  // CodeRabbit on #1536: a close that failed must leave the tag, or the remover reads the open window as an operator's and never finishes the close.
  it('storage: when the window did not close, the tag stays for the remover', () => {
    const result = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow', 'sa-tag': `4242 ${IP}` }, fail: { 'sa-update': 99 } });
    expect(result.status).toBe(1);
    expect(result.calls.some((call) => call.includes('--remove tags.ciwindow'))).toBe(false);
    expect(readFileSync(`${work}/run-${runs}/sa-tag`, 'utf8')).toBe(`4242 ${IP}\n`);
    expect(result.output).toMatch(/::warning::the window did not close; the ciwindow tag stays/);
  });

  it('storage: a tag clear that keeps failing warns and leaves the step green, since the window itself is closed', () => {
    const result = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow', 'sa-tag': `4242 ${IP}` }, fail: { 'sa-tag-clear': 99 } });
    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(/::warning::could not clear the ciwindow tag/);
  });

  it('storage: a default action that cannot be read at the end fails the step rather than passing it', () => {
    const result = close('Close storage firewall window', { state: { 'sa-rules': IP, 'sa-default': 'Allow' }, fail: { 'sa-read': 99 } });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/default action is 'unreadable'/);
    expect(result.left.sa).toEqual([]);
  });

  it('SCM: a default action that differs from the one read before the window still fails the step', () => {
    const result = close('Close SCM firewall window', { state: { 'scm-rules': 'ci-deploy-scm-4242', 'scm-default': 'Allow' } });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/::error::scm default action is 'Allow' after the window closed, expected 'Deny'/);
    expect(result.left.scm).toEqual([]);
  });

  it('SCM and manifest: a temporary rule from another run left behind still fails the step', () => {
    const scm = close('Close SCM firewall window', { state: { 'scm-rules': 'ci-deploy-scm-4242\nci-deploy-scm-1111' } });
    expect(scm.status).toBe(1);
    expect(scm.output).toMatch(/::error::1 ci-deploy-scm-\* rule\(s\) still present/);
    const manifest = close('Close origin window', { state: { 'site-rules': 'ci-manifest-4242\nci-manifest-1111' } });
    expect(manifest.status).toBe(1);
    expect(manifest.output).toMatch(/::error::1 ci-manifest-\* rule\(s\) still on the origin/);
  });

  it('window_retry: one try more than there are pauses, the command output untouched, the last exit code returned', () => {
    const script = [
      `. '${forward(RETRY_HELPER)}'`,
      'n=0; flaky() { n=$((n + 1)); [ "$n" -ge 3 ] && echo "ok after $n"; [ "$n" -ge 3 ]; }',
      'out=$(window_retry "1 2 3" flaky) && echo "got: $out"',
      'never() { return 7; }',
      'window_retry "1 1" never; echo "status $?"',
    ].join('\n');
    const dir = `${work}/helper`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/sleeps`, '');
    const result = spawnSync('bash', ['-c', script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, AZ_STATE: dir }, encoding: 'utf8' });
    expect(result.stdout).toBe('got: ok after 3\nstatus 7\n');
    expect(result.stderr).toMatch(/'flaky' failed \(exit code 1\) on try 1 of 4; trying again in 1 s/);
    expect(result.stderr).toMatch(/::warning::'never' failed 3 times \(last exit code 7\)/);
    expect(readFileSync(`${dir}/sleeps`, 'utf8')).toBe('1\n2\n1\n1\n');
  });
});

// A second merge used to cancel the CI run on the merge before it: every push to main shared one concurrency
// group with `cancel-in-progress: true`, and 134 of 450 runs on main in the 30 days to 2026-12-30 ended cancelled.
describe('ci.yml: a newer run replaces an older one on a pull request, never on main', () => {
  const block = CI.slice(CI.indexOf('\nconcurrency:\n') + 1, CI.indexOf('\njobs:\n'));

  it('names the group after the commit on a push, after the run itself on the nightly schedule and after the ref otherwise, and cancels neither a push nor the nightly run', () => {
    expect(block).toBe(
      [
        'concurrency:',
        "  group: ci-${{ github.workflow }}-${{ github.event_name == 'push' && github.sha || github.event_name == 'schedule' && github.run_id || github.ref }}",
        "  cancel-in-progress: ${{ github.event_name != 'push' && github.event_name != 'schedule' }}",
        '',
      ].join('\n'),
    );
  });

  it('is the only concurrency rule in the file, and the only event that pushes is a push to main', () => {
    expect(CI.split('\n').filter((line) => /^\s*concurrency:/.test(line))).toEqual(['concurrency:']);
    const on = CI.slice(CI.indexOf('\non:\n') + 1, CI.indexOf('\npermissions:\n'));
    expect(on.split('\n').filter((line) => /^ {2}[^\s#]/.test(line))).toEqual(['  pull_request:', '  push:', '  merge_group:', '  schedule:', '  workflow_dispatch:']);
    // The nightly full run: one cron line, once a day. A run started by hand takes no inputs.
    expect(on.split('\n').filter((line) => /^\s*- cron:/.test(line))).toEqual(["    - cron: '47 3 * * *'"]);
    expect(on.slice(on.indexOf('\n  workflow_dispatch:\n') + 1).split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'))).toEqual(['  workflow_dispatch:']);
    // The whole push entry, up to the next event: a tag or another branch added under it fails here.
    const push = on.slice(on.indexOf('\n  push:\n') + 1, on.indexOf('\n  merge_group:\n') + 1);
    expect(push.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'))).toEqual(['  push:', '    branches: [main]']);
  });
});
