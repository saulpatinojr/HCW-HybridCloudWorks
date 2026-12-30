/**
 * The change-detection steps of `codeql.yml` and `iac-validate.yml`, run for
 * real, and a rule for every workflow: no `if grep` (#1429).
 *
 * This is the second half of #1428, which fixed `ci.yml` (see
 * `ci-workflow-steps.test.mjs`). These two workflows had the same weakness.
 * `codeql.yml` had no detect step from 2026-11-04 to 2026-11-24, while CodeQL
 * did not run on pull requests (#1545); the owner turned it back on with the
 * per-language skip on 2026-11-24, and its step is tested here again. Since
 * the owner's decision of 2026-12-30 a push to `main` (a merge) follows the
 * same rule, compared with the commit `main` was at before the push; those
 * runs are here too. What else `codeql.yml` must hold (its triggers, that the
 * weekly run never skips, its concurrency group) is in
 * `codeql-workflow.test.mjs`.
 *
 * ## The weakness
 *
 * A job decides whether a pull request needs it by running `grep -E` with a
 * pattern for file paths (a "filter") over the files the pull request changes.
 * `grep` answers 0 (a changed file matches), 1 (none does) or 2 (it could not
 * read the pattern, for example because a parenthesis is never closed). Written
 * as `if grep -qE ...; then`, the 2 counts as "no", the job is skipped as "no
 * relevant change", and the pull request looks green. Here that would have
 * switched off a CodeQL analysis, or a Terraform or Trivy check (both required
 * checks), without anything turning red.
 *
 * The steps now keep the answer and fail the step on anything but 0 or 1. The
 * names of the jobs and of the checks do not change: a step that fails fails
 * the same check, and a step that answers 0 or 1 behaves exactly as before.
 *
 * ## What is here
 *
 * 1. What the steps are made of, read as text: each takes its filter from a
 *    setting in its `env:` block, the lines that decide are the same as in
 *    `ci.yml`, and nothing lets the step fail without failing the check.
 * 2. The same steps run with bash against a small git repository made in the
 *    temporary folder: with the real filters (a match, no match), with
 *    deliberately broken filters (the step must fail, write no answer for the
 *    broken filter and name the filter), with the workflow's own file changed,
 *    with a base commit that cannot be fetched, and on a push to `main`.
 * 3. A scan of every file in `.github/workflows/` for `if grep` (also `elif`,
 *    `while` and `until`). A few remain on purpose, each listed below with the
 *    reason; a new one, or a listed one that disappears, fails the test.
 *
 * Needs bash, git and grep on the path. Where one is missing the tests that
 * run the shell are skipped, and their names say so; on GitHub Actions a test
 * fails if they are missing, so the shell tests cannot go quiet in CI.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, GIT_TEST_CONFIG, isIfGrepLine, parseJobs, parseMatrixRows } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS = join(REPO, '.github', 'workflows');
const read = (name) => readFileSync(join(WORKFLOWS, name), 'utf8').replace(/\r\n/g, '\n');

const IAC = parseJobs(read('iac-validate.yml'));
const CI = parseJobs(read('ci.yml'));
const CODEQL = parseJobs(read('codeql.yml'));

const CODEQL_JOB = CODEQL.find((job) => job.key === 'analyze');
const CODEQL_ROWS = parseMatrixRows(CODEQL_JOB.lines);
const CODEQL_STEP = 'Detect language changes';
const IAC_STEP = 'Detect infra changes';

/**
 * A path that each CodeQL row's real filter matches. A language this table does
 * not know fails the test that needs it, so a new row is noticed.
 */
const CODEQL_MATCHING_PATH = {
  'javascript-typescript': 'frontend/src/zz-probe.js',
  actions: '.github/workflows/zz-probe.yml',
  python: 'hooks/zz-probe.py',
};

/** The two things iac-validate.yml decides: each has the setting that holds its filter, the output it writes and a path it matches. */
const IAC_DECISIONS = [
  { output: 'infra', filterVar: 'INFRA_FILTER', path: 'infra/zz-probe.tf' },
  { output: 'lab', filterVar: 'LAB_FILTER', path: 'infra-lab/zz-probe.tf' },
];

/** Files in the folders CodeQL is told not to read: each would match a language's filter, and none is a reason to analyse. */
const CODEQL_IGNORED_PATHS = ['.claude/skills/zz-probe/scripts/zz-probe.py', '.agents/zz-probe/zz-probe.js'];

/** More paths a CodeQL row must count as its language, besides the one in CODEQL_MATCHING_PATH. */
const CODEQL_EXTRA_PATHS = [
  ['javascript-typescript', 'frontend/src/zz-probe.tsx'],
  ['javascript-typescript', 'scripts/zz-probe.mjs'],
  ['javascript-typescript', 'frontend/zz-probe.html'],
  ['actions', '.github/actions/zz-probe/action.yml'],
  ['actions', 'tools/zz-probe/action.yaml'],
  ['python', 'tooling/zz-probe.py'],
];

/** Files that always count as a change for their workflow, whatever the filter says. */
const OWN_PATHS = {
  'codeql.yml': ['.github/workflows/codeql.yml', '.github/codeql/codeql-config.yml'],
  'iac-validate.yml': ['.github/workflows/iac-validate.yml'],
};

/** What the script adds after the filter, besides this workflow's own file. */
const EXTRA_ALTERNATIVES = { 'codeql.yml': '|^\\.github/codeql/', 'iac-validate.yml': '', 'ci.yml': '' };

const stepOf = (jobs, jobKey, name) => jobs.find((job) => job.key === jobKey)?.steps.find((step) => step.name === name);

/** One entry per time a change-detection step of these two workflows runs: the CodeQL step once per matrix row. */
const ENTRIES = [
  ...CODEQL_ROWS.map((row) => ({
    file: 'codeql.yml',
    job: 'analyze',
    step: stepOf(CODEQL, 'analyze', CODEQL_STEP),
    label: `codeql.yml / ${row.language}`,
    settings: { LANGUAGE: row.language, IGNORED: stepOf(CODEQL, 'analyze', CODEQL_STEP)?.env.IGNORED },
    decisions: [{ output: 'relevant', filterVar: 'FILTER', filter: row.filter, path: CODEQL_MATCHING_PATH[row.language] }],
  })),
  ...['terraform', 'trivy'].map((job) => {
    const step = stepOf(IAC, job, IAC_STEP);
    return {
      file: 'iac-validate.yml',
      job,
      step,
      label: `iac-validate.yml / ${job}`,
      settings: {},
      decisions: IAC_DECISIONS.map((decision) => ({ ...decision, filter: step?.env[decision.filterVar] })),
    };
  }),
];
/** The CodeQL step once, for what does not depend on the row's filter. */
const DISTINCT = ENTRIES.filter((entry, i) => ENTRIES.findIndex((other) => other.step === entry.step) === i);
const byLabel = (entries) => entries.map((entry) => [entry.label, entry]);

// ---------------------------------------------------------------------------
// 1. What the change-detection steps are made of, read as text.
// ---------------------------------------------------------------------------

/**
 * The twelve lines of one decision, as every change-detection step writes them,
 * with the lines that only tell the reader what happened (the two plain `echo`
 * messages) left as a placeholder because they differ from step to step.
 */
function expectedDecision({ file, filterVar, output }) {
  return [
    'status=0',
    `grep -qE "(\${${filterVar}})"'|^\\.github/workflows/${file.replace(/[\\.]/g, '\\$&')}$${EXTRA_ALTERNATIVES[file]}' <<<"$changed" || status=$?`,
    'if [ "${status}" -eq 0 ]; then',
    `echo "${output}=true" >> "$GITHUB_OUTPUT"`,
    '<message>',
    'elif [ "${status}" -eq 1 ]; then',
    `echo "${output}=false" >> "$GITHUB_OUTPUT"`,
    '<message>',
    'else',
    `echo "::error file=.github/workflows/${file},title=Path filter could not be read::grep -E could not read the path filter of job \${GITHUB_JOB} (exit status \${status}), so the job cannot tell whether it is needed. The filter: \${${filterVar}}"`,
    'exit 1',
    'fi',
  ];
}

/** The decisions in a step's shell: each `status=0` and the eleven lines after it, with comments and blank lines left out and the plain messages hidden. */
function decisionsIn(run) {
  const lines = run
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  return lines
    .map((line, i) => (line === 'status=0' ? lines.slice(i, i + 12) : null))
    .filter(Boolean)
    .map((block) => block.map((line) => (/^echo "[^"]*"$/.test(line) && !line.includes('GITHUB_OUTPUT') && !line.includes('::error') ? '<message>' : line)));
}

/** Every change-detection step this test knows about, in the three workflows, with the decisions it should hold. */
// ci.yml's eleven detect steps all run one script since 2026-12-30, so its shell is read once, from the script.
const CI_DETECT_SCRIPT = 'scripts/ci-what-changed.sh';
const CI_DETECT_STEPS = CI.flatMap((job) => job.steps.filter((step) => step.run?.includes(CI_DETECT_SCRIPT)).map((step) => ({ job: job.key, step })));
const ALL_DETECT_STEPS = [
  { file: 'ci.yml', job: CI_DETECT_SCRIPT, step: { run: readFileSync(join(REPO, CI_DETECT_SCRIPT), 'utf8').replace(/\r\n/g, '\n') }, decisions: [{ filterVar: 'FILTER', output: 'relevant' }] },
  { file: 'codeql.yml', job: 'analyze', step: stepOf(CODEQL, 'analyze', CODEQL_STEP), decisions: [{ filterVar: 'FILTER', output: 'relevant' }] },
  { file: 'iac-validate.yml', job: 'terraform', step: stepOf(IAC, 'terraform', IAC_STEP), decisions: IAC_DECISIONS },
  { file: 'iac-validate.yml', job: 'trivy', step: stepOf(IAC, 'trivy', IAC_STEP), decisions: IAC_DECISIONS },
];

describe('codeql.yml and iac-validate.yml change-detection steps: what they are made of (#1429)', () => {
  it('finds the CodeQL rows and the two IaC steps (a quiet parse would make every test below pass for nothing)', () => {
    expect(CODEQL_ROWS.map((row) => row.language)).toEqual(['javascript-typescript', 'actions', 'python']);
    for (const row of CODEQL_ROWS) expect(CODEQL_MATCHING_PATH[row.language], `no matching path is named for the ${row.language} row`).toBeTruthy();
    expect(ENTRIES.every((entry) => entry.step), 'a detection step was not found').toBe(true);
    expect(ENTRIES.map((entry) => entry.label)).toEqual([
      'codeql.yml / javascript-typescript',
      'codeql.yml / actions',
      'codeql.yml / python',
      'iac-validate.yml / terraform',
      'iac-validate.yml / trivy',
    ]);
    // ci.yml has its eleven, all in its `changes` job since #1545 (five for the
    // jobs with an `if:`, six for the rows of the verify matrix). Each runs the
    // one script and nothing else, so the "one shape" test below compares the
    // script and the three steps that still hold their own shell.
    expect(CI_DETECT_STEPS.map(({ job }) => job)).toEqual(Array(11).fill('changes'));
    for (const { step } of CI_DETECT_STEPS) expect(step.run, step.name).toMatch(/^bash scripts\/ci-what-changed\.sh "[^"]+" "[^"]+"$/);
    expect(ALL_DETECT_STEPS.map(({ file, job }) => `${file}: ${job}`)).toEqual([
      `ci.yml: ${CI_DETECT_SCRIPT}`,
      'codeql.yml: analyze',
      'iac-validate.yml: terraform',
      'iac-validate.yml: trivy',
    ]);
  });

  it('the CodeQL step reads the matrix row\'s filter, and the IaC steps hold theirs in their own env: block', () => {
    expect(stepOf(CODEQL, 'analyze', CODEQL_STEP).env.FILTER).toBe('${{ matrix.filter }}');
    for (const job of ['terraform', 'trivy']) {
      const { env } = stepOf(IAC, job, IAC_STEP);
      expect(env.INFRA_FILTER, `${job}: INFRA_FILTER`).toBe('^infra/');
      expect(env.LAB_FILTER, `${job}: LAB_FILTER`).toBe('^infra-lab/');
    }
  });

  it.each(ALL_DETECT_STEPS.map((entry) => [`${entry.file}: ${entry.job}`, entry]))(
    '%s: the lines that decide are the same in every change-detection step of the three workflows (one shape to learn)',
    (_label, { file, step, decisions }) => {
      const found = decisionsIn(step.run);
      const wanted = decisions.map((decision) => expectedDecision({ file, ...decision }));
      expect(found).toEqual(wanted);
    }
  );

  it.each(ALL_DETECT_STEPS.map((entry) => [`${entry.file}: ${entry.job}`, entry]))(
    '%s: grep appears only in those decisions, so nothing else in the step can read an answer wrongly',
    (_label, { step, decisions }) => {
      const uses = step.run.split('\n').filter((line) => !/^\s*#/.test(line) && /\bgrep\b/.test(line) && !line.includes('::error'));
      expect(uses).toHaveLength(decisions.length);
      for (const line of uses) expect(line.trim()).toMatch(/^grep -qE "\(\$\{[A-Z_]+\}\)"'.*' <<<"\$changed" \|\| status=\$\?$/);
    }
  );

  it('keeps the steps and the jobs as they were: no `if` on the detection step, no `continue-on-error`, no `shell:`', () => {
    for (const { file, jobs, keys } of [
      { file: 'codeql.yml', jobs: CODEQL, keys: ['analyze'] },
      { file: 'iac-validate.yml', jobs: IAC, keys: ['terraform', 'trivy'] },
    ]) {
      for (const key of keys) {
        const job = jobs.find((candidate) => candidate.key === key);
        const step = job.steps.find((candidate) => candidate.name === (file === 'codeql.yml' ? CODEQL_STEP : IAC_STEP));
        // A condition on the step would let a job skip the very step that decides; continue-on-error would turn its failure green.
        expect(step.if, `${file} ${key}: the detection step must run every time`).toBeUndefined();
        expect(step['continue-on-error'], `${file} ${key}: the detection step must not continue on error`).toBeUndefined();
        expect(job.lines.filter((line) => /^ {4}(continue-on-error|if):/.test(line)), `${file} ${key}: the job must not continue on error or have an if`).toEqual([]);
      }
      // The tests below run each step's text with `bash -e`, which is what a step with no `shell:` gets on the runner.
      expect(read(file).split('\n').filter((line) => /^\s*(- )?shell:/.test(line)), `${file} sets a shell`).toEqual([]);
    }
  });

  it('keeps the check names: the job ids and names, and the CodeQL matrix, are untouched', () => {
    // scripts/ruleset-contexts.test.mjs holds the list the ruleset requires (the two IaC names are on it; the CodeQL
    // `Analyze …` names are not, and stay as they are so the checks keep one name over time).
    expect(CODEQL_JOB.lines.find((line) => /^ {4}name:/.test(line))).toBe('    name: Analyze ${{ matrix.language }}');
    expect(IAC.map((job) => job.key)).toEqual(['terraform', 'trivy']);
    expect(IAC.find((job) => job.key === 'terraform').lines.find((line) => /^ {4}name:/.test(line))).toBe('    name: fmt, validate, tflint');
    expect(IAC.find((job) => job.key === 'trivy').lines.find((line) => /^ {4}name:/.test(line))).toBe('    name: Trivy IaC misconfiguration scan');
  });
});

// ---------------------------------------------------------------------------
// 2. The same steps, run with bash.
// ---------------------------------------------------------------------------
const TOOLS = findBashTools();
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('codeql.yml and iac-validate.yml change-detection steps: bash is there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash, git and grep are present, so the shell tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
  });
});

describe.skipIf(!TOOLS.ready)(`codeql.yml and iac-validate.yml change-detection steps: run with bash${SKIPPED}`, () => {
  let work;
  let repo;
  let outputs;
  let baseSha;
  let counter = 0;

  /** The environment of a child process: ours, without git's own variables (a git hook sets some) and the ones the steps read. */
  function cleanEnv(extra) {
    const env = { ...process.env };
    for (const name of Object.keys(env)) {
      if (name.startsWith('GIT_') || ['FILTER', 'INFRA_FILTER', 'LAB_FILTER', 'LANGUAGE', 'IGNORED', 'BASE_SHA', 'BEFORE_SHA'].includes(name)) delete env[name];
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

  /** A commit on top of `base` that adds `files`, tagged `tag`: the head of a pull request that changes only them. */
  const commit = (tag, files) => {
    git('checkout', '-q', '--detach', 'base');
    for (const file of files) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), `${tag}\n`);
    }
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', tag);
    git('tag', tag);
  };

  /** The tag of the commit that changes only `path` (a git tag cannot hold every character a path can, so they are numbered). */
  const tags = new Map();
  const tagFor = (path) => {
    if (!tags.has(path)) tags.set(path, `only-${tags.size}`);
    return tags.get(path);
  };

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'codeql-iac-steps-')));
    repo = `${work}/repo`;
    outputs = `${work}/outputs`;
    mkdirSync(repo);
    mkdirSync(outputs);
    git('init', '-q');
    writeFileSync(join(repo, 'README.md'), 'base\n');
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', 'base');
    git('tag', 'base');
    baseSha = git('rev-parse', 'base');
    // One commit per path, so a test learns whether the step's OWN filter matched its OWN path.
    const paths = new Set(['notes/zz-unrelated.txt', ...CODEQL_IGNORED_PATHS, ...CODEQL_EXTRA_PATHS.map(([, path]) => path), ...Object.values(OWN_PATHS).flat()]);
    for (const entry of ENTRIES) for (const decision of entry.decisions) paths.add(decision.path);
    for (const path of paths) commit(tagFor(path), [path]);
  }, 60_000);

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  /**
   * Run the step's shell the way a runner does (`bash -e`), on the commit that
   * changes only `path`, as a pull request whose base is `base`. `filters`
   * replaces the filter settings it names; the others keep the workflow's own.
   * For a push, `before` is the commit the branch was at before it (only
   * codeql.yml reads it), and `ref` checks out another commit than `path`'s.
   */
  function run(entry, { path, ref, filters = {}, base = baseSha, before = baseSha, event = 'pull_request' }) {
    git('checkout', '-q', '--detach', ref ?? tagFor(path));
    const output = `${outputs}/out-${(counter += 1)}.txt`;
    const real = Object.fromEntries(entry.decisions.map((decision) => [decision.filterVar, decision.filter]));
    // A filter the workflow does not have (the step still has its pattern inline) is simply not passed; the tests that need it say so.
    for (const name of Object.keys(real)) if (real[name] === undefined) delete real[name];
    const result = spawnSync('bash', ['-e', '-c', entry.step.run], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ GITHUB_EVENT_NAME: event, GITHUB_JOB: entry.job, GITHUB_OUTPUT: output, BASE_SHA: base, BEFORE_SHA: before, ...entry.settings, ...real, ...filters }),
    });
    return { status: result.status, log: `${result.stdout}${result.stderr}`, written: existsSync(output) ? readFileSync(output, 'utf8') : '' };
  }

  /** What the step writes when exactly the outputs in `trueOutputs` are true. */
  const answers = (entry, trueOutputs) => entry.decisions.map((decision) => `${decision.output}=${trueOutputs.includes(decision.output)}\n`).join('');
  const everyOutput = (entry) => entry.decisions.map((decision) => decision.output);
  const hasAnswerFor = (written, output) => written.split('\n').some((line) => line.startsWith(`${output}=`));

  describe('with the real filters', () => {
    it.each(byLabel(ENTRIES))('%s: a changed file a filter matches turns on that answer only', (_label, entry) => {
      for (const decision of entry.decisions) {
        expect(decision.path, `no path that matches the "${decision.output}" filter of ${entry.label} is named in this test`).toBeTruthy();
        const result = run(entry, { path: decision.path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `changing ${decision.path} must turn on ${decision.output} and nothing else`).toBe(answers(entry, [decision.output]));
      }
    });

    it.each(byLabel(ENTRIES))('%s: a changed file no filter matches turns every answer off', (_label, entry) => {
      const result = run(entry, { path: 'notes/zz-unrelated.txt' });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe(answers(entry, []));
    });
  });

  describe('codeql.yml: what counts as a language (owner decision 2026-11-24)', () => {
    const CODEQL_ENTRIES = ENTRIES.filter((entry) => entry.file === 'codeql.yml');

    it.each(CODEQL_EXTRA_PATHS)('the %s row analyses when %s changes, and no other row does', (language, path) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = run(entry, { path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `${entry.label} on ${path}`).toBe(`relevant=${entry.settings.LANGUAGE === language}\n`);
      }
    });

    it.each(CODEQL_IGNORED_PATHS.map((path) => [path]))('no row analyses when only %s changes (CodeQL is told not to read that folder)', (path) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = run(entry, { path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `${entry.label} on ${path}`).toBe('relevant=false\n');
      }
    });

    it('a documentation-only pull request skips every language, and says that nothing is uploaded', () => {
      for (const entry of CODEQL_ENTRIES) {
        const result = run(entry, { path: 'notes/zz-unrelated.txt' });
        expect(result.written).toBe('relevant=false\n');
        expect(result.log).toContain(`no ${entry.settings.LANGUAGE} change`);
        expect(result.log).toContain('uploading nothing');
      }
    });

    it('a pattern for the ignored folders that sed cannot read stops the step and writes no answer', () => {
      for (const entry of CODEQL_ENTRIES) {
        const result = run(entry, { path: 'notes/zz-unrelated.txt', filters: { IGNORED: '^(unclosed' } });
        expect(result.status, result.log).not.toBe(0);
        expect(result.written).toBe('');
      }
    });

    it.each([['schedule'], ['workflow_dispatch']])('a %s run analyses every language, whatever changed', (event) => {
      for (const entry of CODEQL_ENTRIES) {
        // BASE_SHA and BEFORE_SHA are empty on these events, as on the runner.
        const result = run(entry, { path: 'notes/zz-unrelated.txt', event, base: '', before: '' });
        expect(result.status, result.log).toBe(0);
        expect(result.written).toBe('relevant=true\n');
        expect(result.log).toContain(`${event} run — analysing every language in full`);
      }
    });
  });

  describe('codeql.yml: a push to main analyses the languages the merge changed (owner decision 2026-12-30)', () => {
    const CODEQL_ENTRIES = ENTRIES.filter((entry) => entry.file === 'codeql.yml');
    const PYTHON = CODEQL_MATCHING_PATH.python;
    // On a push the pull request's base is empty, as on the runner: only `before` can be the base.
    const push = (entry, options) => run(entry, { event: 'push', base: '', ...options });

    it.each(Object.entries(CODEQL_MATCHING_PATH))('a merge that changes only a %s file analyses that language and no other', (language, path) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `${entry.label} on ${path}`).toBe(`relevant=${entry.settings.LANGUAGE === language}\n`);
      }
    });

    it('a merge that changes no analysed language analyses nothing, ends green, and each job says it skipped', () => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path: 'notes/zz-unrelated.txt' });
        expect(result.status, result.log).toBe(0);
        expect(result.written).toBe('relevant=false\n');
        expect(result.log).toContain(`no ${entry.settings.LANGUAGE} change`);
        expect(result.log).toContain('uploading nothing');
      }
    });

    it.each([
      ['is all zeros', '0'.repeat(40), 'names no earlier commit'],
      ['is empty', '', 'names no earlier commit'],
      ['is a commit this clone does not have', 'f'.repeat(40), 'could not compute the diff'],
      ['is not a commit id at all', 'zz-not-a-commit', 'could not compute the diff'],
    ])('a push whose earlier commit %s analyses every language', (_what, before, message) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path: 'notes/zz-unrelated.txt', before });
        expect(result.status, result.log).toBe(0);
        expect(result.written).toBe('relevant=true\n');
        expect(result.log).toContain(message);
      }
    });

    it('a push that carries several commits is compared with where main was before all of them', () => {
      // A Python commit, then a commit on top of it that changes only a text file.
      git('checkout', '-q', '--detach', tagFor(PYTHON));
      writeFileSync(join(repo, 'zz-later.txt'), 'later\n');
      git('add', '-A');
      git('commit', '-q', '--no-verify', '-m', 'later');
      git('tag', 'zz-python-then-text');
      for (const entry of CODEQL_ENTRIES) {
        // Both commits arrive in one push: the Python change is seen, though the last commit holds none.
        const both = push(entry, { ref: 'zz-python-then-text' });
        expect(both.status, both.log).toBe(0);
        expect(both.written, `${entry.label}, both commits`).toBe(`relevant=${entry.settings.LANGUAGE === 'python'}\n`);
        // Only the second commit arrives (main was already at the Python one): nothing to analyse.
        const second = push(entry, { ref: 'zz-python-then-text', before: git('rev-parse', tagFor(PYTHON)) });
        expect(second.status, second.log).toBe(0);
        expect(second.written, `${entry.label}, second commit only`).toBe('relevant=false\n');
      }
      // Six runs of bash: more than the default five seconds on a slow machine.
    }, 30_000);

    it('a file renamed out of a language counts as a change in that language, on a merge and on a pull request', () => {
      // The Python commit, then a commit that only renames its file to .txt. git would print just the new
      // name; --no-renames lists the old one too, so the language whose file went away is analysed.
      git('checkout', '-q', '--detach', tagFor(PYTHON));
      git('mv', PYTHON, PYTHON.replace(/\.py$/, '.txt'));
      git('commit', '-q', '--no-verify', '-m', 'renamed');
      git('tag', 'zz-python-renamed-to-text');
      const before = git('rev-parse', tagFor(PYTHON));
      // Without --no-renames git reports this commit as one rename and prints only the .txt name.
      expect(git('diff', '--name-only', '-M', before, 'zz-python-renamed-to-text')).toBe(PYTHON.replace(/\.py$/, '.txt'));
      for (const entry of CODEQL_ENTRIES) {
        const wanted = `relevant=${entry.settings.LANGUAGE === 'python'}\n`;
        const merge = push(entry, { ref: 'zz-python-renamed-to-text', before });
        expect(merge.status, merge.log).toBe(0);
        expect(merge.written, `${entry.label}, merge`).toBe(wanted);
        const pullRequest = run(entry, { ref: 'zz-python-renamed-to-text', base: before, before: '' });
        expect(pullRequest.status, pullRequest.log).toBe(0);
        expect(pullRequest.written, `${entry.label}, pull request`).toBe(wanted);
      }
      // Six runs of bash: more than the default five seconds on a slow machine.
    }, 30_000);

    it.each(OWN_PATHS['codeql.yml'].map((path) => [path]))('a merge that changes %s analyses every language', (path) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `${entry.label} on ${path}`).toBe('relevant=true\n');
      }
    });

    it.each(CODEQL_IGNORED_PATHS.map((path) => [path]))('a merge that changes only %s analyses nothing (CodeQL is told not to read that folder)', (path) => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path });
        expect(result.status, result.log).toBe(0);
        expect(result.written, `${entry.label} on ${path}`).toBe('relevant=false\n');
      }
    });

    it('a filter grep cannot read fails the job on a push too: it does not pass for "nothing changed"', () => {
      for (const entry of CODEQL_ENTRIES) {
        const result = push(entry, { path: 'notes/zz-unrelated.txt', filters: { FILTER: '^(unclosed' } });
        expect(result.status, result.log).not.toBe(0);
        expect(result.written).toBe('');
        expect(result.log).toContain('The filter: ^(unclosed');
      }
    });
  });

  describe('a filter grep cannot read stops the job and says which one', () => {
    // Each of these makes grep -E exit 2 (GNU grep and the BSD grep on a Mac alike). The last one ends in a
    // backslash, which would join onto the `|` added after the filter if the filter were not put in brackets.
    const BROKEN = ['^(unclosed', '[a-', 'a\\'];

    it.each(byLabel(ENTRIES))('%s', (_label, entry) => {
      entry.decisions.forEach((decision, index) => {
        for (const filter of BROKEN) {
          // On a commit no filter matches, the old `if grep` answered "no" and wrote relevant=false (or infra=false, lab=false).
          const result = run(entry, { path: 'notes/zz-unrelated.txt', filters: { [decision.filterVar]: filter } });
          const where = `${decision.filterVar}=${filter}`;
          expect(result.status, `${where}: the step must fail\n${result.log}`).not.toBe(0);
          expect(hasAnswerFor(result.written, decision.output), `${where}: the step must not write ${decision.output}=...`).toBe(false);
          // Whatever it wrote before it reached the broken filter can only be an earlier decision's answer.
          if (index === 0) expect(result.written, `${where}: the first decision failed, so nothing is written`).toBe('');
          expect(result.log, `${where}: the message must name the filter`).toContain(`The filter: ${filter}`);
          expect(result.log, `${where}: the message must name the job`).toContain(`job ${entry.job}`);
          expect(result.log, `${where}: the message must point at the workflow file`).toContain(`::error file=.github/workflows/${entry.file},title=Path filter could not be read::`);
          expect(result.log).toMatch(/could not read the path filter/);
        }
      });
    });
  });

  describe('everything else the steps did before is unchanged', () => {
    it.each(byLabel(DISTINCT))('%s: the workflow\'s own files are always relevant, whatever the filters say', (_label, entry) => {
      const nothing = Object.fromEntries(entry.decisions.map((decision) => [decision.filterVar, '^zz-nothing-matches-this$']));
      for (const path of OWN_PATHS[entry.file]) {
        const result = run(entry, { path, filters: nothing });
        expect(result.status, `${path}\n${result.log}`).toBe(0);
        expect(result.written, path).toBe(answers(entry, everyOutput(entry)));
      }
    });

    it.each(byLabel(DISTINCT))('%s: a base commit that cannot be fetched means run everything', (_label, entry) => {
      const result = run(entry, { path: 'notes/zz-unrelated.txt', base: '0'.repeat(40) });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe(answers(entry, everyOutput(entry)));
      expect(result.log).toContain('could not compute the diff');
    });

    // A merge queue entry (merge_group) needs the required contexts too, and
    // is diffed like a pull request. codeql.yml does not listen for it.
    it.each(byLabel(ENTRIES.filter((entry) => entry.file === 'iac-validate.yml')))('%s: a merge queue entry is diffed like a pull request', (_label, entry) => {
      const nothing = run(entry, { path: 'notes/zz-unrelated.txt', event: 'merge_group' });
      expect(nothing.status, nothing.log).toBe(0);
      expect(nothing.written).toBe(answers(entry, []));
      for (const decision of entry.decisions) {
        const result = run(entry, { path: decision.path, event: 'merge_group' });
        expect(result.status, result.log).toBe(0);
        expect(result.written).toBe(answers(entry, [decision.output]));
      }
    });

    // codeql.yml looks at what a push changed since 2026-12-30; its push runs are in their own block above.
    const NOT_CODEQL = DISTINCT.filter((entry) => entry.file !== 'codeql.yml');

    it.each(byLabel(NOT_CODEQL))('%s: a push to main runs everything', (_label, entry) => {
      const result = run(entry, { path: 'notes/zz-unrelated.txt', event: 'push' });
      expect(result.status, result.log).toBe(0);
      expect(result.written).toBe(answers(entry, everyOutput(entry)));
      expect(result.log).toContain('non-pull_request event');
    });

    it.each(byLabel(DISTINCT))('%s: a broken filter does not matter on a push or when the diff cannot be computed (those paths never read it)', (_label, entry) => {
      const broken = Object.fromEntries(entry.decisions.map((decision) => [decision.filterVar, '^(unclosed']));
      // On a push iac-validate.yml never reads the filter; codeql.yml does not read it when the push names no earlier commit.
      const push = run(entry, { path: 'notes/zz-unrelated.txt', event: 'push', before: '0'.repeat(40), filters: broken });
      expect(push.status, push.log).toBe(0);
      expect(push.written).toBe(answers(entry, everyOutput(entry)));
      const noDiff = run(entry, { path: 'notes/zz-unrelated.txt', base: '0'.repeat(40), filters: broken });
      expect(noDiff.status, noDiff.log).toBe(0);
      expect(noDiff.written).toBe(answers(entry, everyOutput(entry)));
    });
  });
});

// ---------------------------------------------------------------------------
// 3. No `if grep` in any workflow, except the ones listed here with a reason.
// ---------------------------------------------------------------------------

/**
 * Lines of the form `if grep ...`, `elif`, `while` or `until` (also `if ! grep`
 * and `if ! printf ... | grep`), read from the shell of every file in
 * `.github/workflows/`. A line that ends in a backslash is joined to the next.
 *
 * Why this is a problem when `grep` is not negated: `grep` answers 2 when it
 * cannot read its pattern or its input, and `if` takes every answer other than
 * 0 as "no". For a path filter that means "no relevant change" and the job
 * is switched off; for a guard that refuses a bad patch it means "nothing
 * wrong found" and the patch goes on. A negated `if ! grep` takes the 2 as "no
 * match" and stops, which is the safe way round for a check that insists on a match.
 */
function ifGrepLines(file) {
  const joined = read(file).replace(/\\\n\s*/g, ' ').split('\n');
  return joined
    .map((line) => line.trim())
    .filter((line) => !line.startsWith('#'))
    .filter(isIfGrepLine);
}

/**
 * The `if grep` lines that remain, by workflow file. Each is a fixed pattern
 * judged against a file or a value, none is a path filter that decides whether
 * a job runs (those are the steps tested above), and each says why it is safe
 * to leave. Add a line here only with a reason a reviewer can check.
 */
const NEGATED = 'Negated (`if ! grep`), so grep answering 2 counts as "no match" and the step refuses and fails: the safe way round for a check that insists on a match.';
const GUARD = 'A guard that refuses a bad patch, not a path filter that decides whether a job runs. The pattern is fixed and valid, so grep can answer 2 only if it cannot read the file, and ';
// The step writes patched.txt itself, a few lines above, and `comm` reads it (in an assignment, under set -euo pipefail) before this grep does.
const PATCHED_LIST = `${GUARD}the step wrote that list itself a few lines earlier and its \`comm\` line reads it before this line, failing the step if it cannot.`;
// The first reader of the patch file is the grep itself; `git apply --numstat` reads it next, in a pipeline under pipefail, before anything is accepted or applied.
const PATCH_FILE = `${GUARD}the next lines of the step feed the same file to \`git apply --numstat\` under pipefail, which fails the step before anything is accepted or applied.`;
const REMAINING_IF_GREP = {
  'addon-guide-check.yml': [
    { line: `if ! printf '%s' "\${ADDON_ID}" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$'; then`, why: NEGATED },
    { line: `if ! printf '%s' "\${WORKFLOW_SHA}" | grep -Eq '^[0-9a-f]{40}$'; then`, why: NEGATED },
  ],
  'cloudflare-ranges.yml': [{ line: `if grep -E '^(\\.github/|scripts/)' "\${RUNNER_TEMP}/cloudflare-ranges/patched.txt"; then`, why: PATCHED_LIST }],
  'deploy-azure-frontend.yml': [{ line: `if ! grep -qF -- "\${required}" "\${body_file}"; then`, why: NEGATED }],
  'lab-supply-chain.yml': [
    { line: `if grep -E '^(\\.github/|scripts/)' "\${RUNNER_TEMP}/lab-pins/patched.txt" | grep -vE '^scripts/fixtures/'; then`, why: PATCHED_LIST },
    { line: `if grep -qx 'lab-host/bootstrap.sh' "\${RUNNER_TEMP}/lab-pins/patched.txt"; then`, why: PATCHED_LIST },
  ],
  'update-version-floors.yml': [
    { line: `if grep -qE '^(GIT binary patch|Binary files )' "\${patch}"; then`, why: PATCH_FILE },
    { line: `if grep -qE '^((rename|copy) (from|to) |(old|new|deleted file|new file) mode |(dis)?similarity index )' "\${patch}"; then`, why: PATCH_FILE },
    { line: `if ! grep -qx 'scripts/version-floors.json' "\${dir}/patched.txt"; then`, why: NEGATED },
  ],
};

describe('no workflow decides with `if grep` (#1429)', () => {
  const FILES = readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();

  it('finds the workflow files (a quiet read would make the scan below pass for nothing)', () => {
    expect(FILES.length).toBeGreaterThan(20);
    for (const name of ['ci.yml', 'codeql.yml', 'iac-validate.yml']) expect(FILES).toContain(name);
  });

  it('finds the `if grep` shapes it is meant to find', () => {
    // The scan is only worth anything if it sees the old shape. These two lines are the ones #1429 replaced
    // (the first was in the codeql.yml detect step).
    const sample = isIfGrepLine;
    expect(sample(`if grep -qE "\${FILTER}"'|^\\.github/workflows/codeql\\.yml$' <<<"$changed"; then`)).toBe(true);
    expect(sample(`if grep -qE '^(infra/|\\.github/workflows/iac-validate\\.yml$)' <<<"$changed"; then`)).toBe(true);
    expect(sample('elif ! grep -q x file; then')).toBe(true);
    expect(sample('while grep -q x file; do')).toBe(true);
    expect(sample('if ! printf x | egrep -q y; then')).toBe(true);
    // And not these: grep kept as a status, a comment, a YAML key, a value that merely has "grep" in its name.
    expect(sample('grep -qE "(${FILTER})" <<<"$changed" || status=$?')).toBe(false);
    expect(sample('if [ "${status}" -eq 0 ]; then')).toBe(false);
    expect(sample('if: steps.changes.outputs.relevant == \'true\'')).toBe(false);
    expect(sample('if [ -n "$pregrepped" ]; then')).toBe(false);
  });

  it.each(FILES.map((name) => [name]))('%s has no `if grep` that is not listed with a reason', (name) => {
    const allowed = (REMAINING_IF_GREP[name] ?? []).map((entry) => entry.line);
    const offenders = ifGrepLines(name).filter((line) => !allowed.includes(line));
    expect(
      offenders,
      `${name} tests grep inside an \`if\`. grep exits 2 when it cannot read its pattern, and \`if\` takes that as "no match", so a broken filter ` +
        'would skip a job (or let a bad patch through). Keep the exit status instead (status=0; grep ... || status=$?) and fail the step on anything ' +
        'but 0 or 1, as the change-detection steps in ci.yml, codeql.yml and iac-validate.yml do. Only a line with a reason in REMAINING_IF_GREP may stay:\n  ' +
        offenders.join('\n  ')
    ).toEqual([]);
  });

  it('every listed exception is still there and still has a reason (a stale entry would hide a gap)', () => {
    for (const [name, entries] of Object.entries(REMAINING_IF_GREP)) {
      expect(FILES, `${name} is listed but is not a workflow file`).toContain(name);
      const present = ifGrepLines(name);
      for (const { line, why } of entries) {
        expect(present, `${name}: this listed line is no longer in the file, so remove it from REMAINING_IF_GREP:\n  ${line}`).toContain(line);
        expect(why.length, `${name}: ${line} needs a reason`).toBeGreaterThan(40);
      }
    }
  });

  it('lists nothing in the three workflows whose change-detection steps are tested above', () => {
    for (const name of ['ci.yml', 'codeql.yml', 'iac-validate.yml']) expect(REMAINING_IF_GREP[name], `${name} must have no \`if grep\` at all`).toBeUndefined();
  });
});

// A second merge that changed infra/ used to cancel the IaC Validation run on the merge before it: every push to
// main shared one concurrency group with `cancel-in-progress: true`. The rule is now the one ci.yml has.
describe('iac-validate.yml: a newer run replaces an older one on a pull request, never on main', () => {
  const TEXT = read('iac-validate.yml');
  const block = TEXT.slice(TEXT.indexOf('\nconcurrency:\n') + 1, TEXT.indexOf('\njobs:\n'));

  it('names the group after the commit on a push and after the ref otherwise, and cancels only what is not a push', () => {
    expect(block).toBe(
      [
        'concurrency:',
        "  group: iac-${{ github.workflow }}-${{ github.event_name == 'push' && github.sha || github.ref }}",
        "  cancel-in-progress: ${{ github.event_name != 'push' }}",
        '',
      ].join('\n'),
    );
  });

  it('is the only concurrency rule in the file, and the only event that pushes is a push to main', () => {
    expect(TEXT.split('\n').filter((line) => /^\s*concurrency:/.test(line))).toEqual(['concurrency:']);
    const on = TEXT.slice(TEXT.indexOf('\non:\n') + 1, TEXT.indexOf('\npermissions:\n'));
    expect(on.split('\n').filter((line) => /^ {2}[^\s#]/.test(line))).toEqual(['  pull_request:', '  push:', '  merge_group:']);
    // The whole push entry, up to the next event: a tag or another branch added under it fails here.
    const push = on.slice(on.indexOf('\n  push:\n') + 1, on.indexOf('\n  # A merge queue entry'));
    expect(push.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'))).toEqual([
      '  push:',
      '    branches: [main]',
      '    paths:',
      "      - 'infra/**'",
      "      - 'infra-lab/**'",
    ]);
  });
});

// The docs site workflow deploys on main. A build on a pull request may be cancelled by a newer push; a run on
// main is a deploy and must never be. A wrong value here cuts a deploy off half-way, so the block is held.
describe('docs-pages.yml: a pull request build can be cancelled, a deploy on main never', () => {
  const TEXT = read('docs-pages.yml');
  const block = TEXT.slice(TEXT.indexOf('\nconcurrency:\n') + 1, TEXT.indexOf('\njobs:\n'));

  it('names a pull request group after its number and cancels only on a pull request', () => {
    expect(block).toBe(
      [
        'concurrency:',
        '  group: docs-pages-${{ github.event.pull_request.number || github.ref }}',
        "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
        '',
      ].join('\n'),
    );
    expect(TEXT.split('\n').filter((line) => /^\s*concurrency:/.test(line))).toEqual(['concurrency:']);
  });

  it('deploys only when the event is not a pull request, and lists no pull request types of its own', () => {
    const deploy = TEXT.slice(TEXT.indexOf('\n  deploy:\n') + 1);
    expect(deploy).toContain("    if: github.event_name != 'pull_request'\n");
    // With the default types (opened, synchronize, reopened) no pull request event fires once it is merged.
    const on = TEXT.slice(TEXT.indexOf('\non:\n') + 1, TEXT.indexOf('\npermissions:\n'));
    const pull = on.slice(on.indexOf('\n  pull_request:\n') + 1, on.indexOf('\n  push:\n') + 1);
    expect(pull).not.toMatch(/^\s*types:/m);
  });
});
