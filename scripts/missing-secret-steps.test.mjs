/**
 * A missing secret fails the run.
 *
 * Six jobs begin by asking "is my secret set?", and seven more ask "is the
 * App configured?" (a secret and a variable) once they have a pull request
 * to open. Until this test, an empty secret printed a notice, skipped the
 * real work and ended green. That was
 * right before the estate was deployed. Since then it meant that a secret
 * someone deleted, renamed, or moved to an environment the job does not
 * declare stopped a production monitor without one red run:
 * check-workflow-health.mjs reads run results, so it saw a healthy workflow.
 *
 * These tests run each "is it set?" step's own bash, as a runner does, and
 * hold it to two answers: set means go on, empty means a red run whose error
 * names the secret and the page where it is set. No secret's value is read
 * here; the step is given a made-up one.
 *
 * A gate with `variable` needs both: the secret and that repository variable.
 * Its step is also run with each one empty, and with both.
 *
 * A gate with `shared: true` asks through the shared action
 * (.github/actions/app-token): the job passes the secret and the variable in,
 * and the question itself is the action's first step. For those the tests
 * read the job's call and run the action's step, with the job's own `what`.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseJobs, parseSteps } from './lib/workflow-text.mjs';

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
const APP_TOKEN_ACTION = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'actions', 'app-token', 'action.yml');
// How a job calls the shared action, and the name its calling step carries.
// The call's whole value as the file has it: the path, then the scanner note app-token-action.test.mjs holds the line to.
const APP_TOKEN_USES = './.github/actions/app-token # zizmor: ignore[self-repository] actionlint 1.7.12 rejects $/ (docs/security/scanner-triage.md)';
const APP_TOKEN_CALL = "Get the App's token";

/**
 * Each job that needs a secret before it can do anything: the file, the job
 * and step that ask, the secret, and `environment` when the job declares one
 * (the secret may then be an environment secret, so the error names both pages).
 */
const GATES = [
  { file: 'monitor-functions-registered.yml', job: 'armed', step: 'Is the READER_CLIENT_ID secret set?', secret: 'READER_CLIENT_ID' },
  { file: 'monitor-unresolved-secrets.yml', job: 'armed', step: 'Is the READER_CLIENT_ID secret set?', secret: 'READER_CLIENT_ID' },
  { file: 'checks-weekly.yml', job: 'armed', step: 'Is the ALERT_READER_CLIENT_ID secret set?', secret: 'ALERT_READER_CLIENT_ID' },
  { file: 'remove-ci-access-windows.yml', job: 'armed', step: 'Is the MANIFEST_WINDOW_CLIENT_ID secret set?', secret: 'MANIFEST_WINDOW_CLIENT_ID' },
  { file: 'publish-content-manifest.yml', job: 'armed', step: 'Is the MANIFEST_WINDOW_CLIENT_ID secret set?', secret: 'MANIFEST_WINDOW_CLIENT_ID' },
  { file: 'tfc-plan-check.yml', job: 'check', step: 'Is the token set?', secret: 'TFC_TOKEN', environment: 'automation' },
  { file: 'terraform-drift.yml', job: 'plan', step: 'Is the token set?', secret: 'TFC_TOKEN', environment: 'automation' },
  { file: 'terraform-state-backup.yml', job: 'backup', step: 'Is the token set?', secret: 'TFC_TOKEN', environment: 'terraform-state-backup' },
];

/**
 * The seven jobs that open a pull request with the repository's GitHub App.
 * Each needs the App's key (a secret) and the App's id (a variable), and each
 * declares the `automation` environment. `what` is how the error begins: what
 * the run found, before it says that no pull request was opened. Each row is
 * written out in full, with no shared object spread in, so that the CI filter
 * guard (ci-filters.test.mjs) can follow which workflow files this test reads.
 * `shared: true` marks a job that asks through the shared action; a row
 * without it still carries its own copy of the step, and
 * app-token-action.test.mjs says why.
 */
const APP_GATES = [
  { file: 'cloudflare-ranges.yml', job: 'pull-request', what: 'The Cloudflare ranges moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
  { file: 'lab-supply-chain.yml', job: 'pull-request', what: 'A pin moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
  { file: 'publish-content-manifest.yml', job: 'commit', what: 'The manifest changed', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
  { file: 'publish-lab-image.yml', job: 'pin-pull-request', what: 'New digests were published', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'update-avm-versions.yml', job: 'commit', what: 'A pin moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
  { file: 'update-learn-catalogue.yml', job: 'commit', what: 'The catalogue changed', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
  { file: 'update-version-floors.yml', job: 'commit', what: 'A floor moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation', shared: true },
];

const jobOf = ({ file, job }) => {
  const text = readFileSync(join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
  return { text, job: parseJobs(text).find((j) => j.key === job) };
};
/** The step of the job that asks: its own "is it set?" step, or its call of the shared action. */
const callOf = (gate) => jobOf(gate).job?.steps.find((s) => s.name === (gate.shared ? APP_TOKEN_CALL : gate.step));
/** The shared action's steps. They sit two spaces further left than a job's, so they are moved in before they are read. */
const actionSteps = () =>
  parseSteps(
    readFileSync(APP_TOKEN_ACTION, 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => (line === '' ? line : `  ${line}`)),
  );
/** The step whose bash asks the question: the job's own, or the shared action's with the job's `what` given to it. */
const stepOf = (gate) => (gate.shared ? actionSteps().find((s) => s.name === gate.step) : callOf(gate));

// On Windows only a Git Bash (MSYSTEM set) is the bash these steps are written for.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) && spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

// The four kinds of event that start a workflow holding such a step, for the last test in this file.
const EVENTS = ['pull_request', 'push', 'schedule', 'workflow_dispatch'];
// The only programs the last test lets a step start by name: they print or copy text, and reach nothing but the files the script names.
const ALLOWED_TOOLS = ['cat', 'tee'];
// bash by its full path, for a run whose PATH is an empty folder.
// (On Windows the Git Bash path is turned into a Windows one with cygpath.)
const BASH =
  (bashUsable && spawnSync('bash', ['-c', process.platform === 'win32' ? 'cygpath -w "$(type -P bash)"' : 'type -P bash'], { encoding: 'utf8' }).stdout.trim()) || 'bash';

describe('each job that needs a secret asks for it in a step that reads it from `secrets`', () => {
  it.each([...GATES, ...APP_GATES])('$file: "$step" reads $secret', (gate) => {
    const step = stepOf(gate);
    expect(step, 'the step exists').toBeDefined();
    if (gate.shared) {
      // The job reads the secret and the variable and hands both to the action, with what it found.
      const call = callOf(gate);
      expect(call, 'the job calls the shared action').toBeDefined();
      expect(call.uses).toBe(APP_TOKEN_USES);
      expect(call.id).toBe('app');
      const given = call.lines.slice(call.lines.findIndex((line) => line === '        with:') + 1).filter((line) => /^ {10}\S/.test(line)).map((line) => line.trim());
      expect(given).toEqual([`app-id: \${{ vars.${gate.variable} }}`, `private-key: \${{ secrets.${gate.secret} }}`, `what: ${gate.what}`]);
      // The action's step takes them from its inputs, under the names its bash tests.
      expect(step.env[gate.secret]).toBe('${{ inputs.private-key }}');
      expect(step.env[gate.variable]).toBe('${{ inputs.app-id }}');
      expect(step.env.WHAT).toBe('${{ inputs.what }}');
      expect(step.run).not.toMatch(new RegExp(`echo[^\\n]*"\\$\\{?(${gate.secret}|${gate.variable})\\}?"`));
      return;
    }
    expect(step.env[gate.secret]).toBe(`\${{ secrets.${gate.secret} }}`);
    // The value is only tested for being empty; it is never printed.
    expect(step.run).not.toMatch(new RegExp(`echo[^\\n]*"\\$\\{?${gate.secret}\\}?"`));
    if (gate.variable) {
      expect(step.env[gate.variable]).toBe(`\${{ vars.${gate.variable} }}`);
      expect(step.run).not.toMatch(new RegExp(`echo[^\\n]*"\\$\\{?${gate.variable}\\}?"`));
    }
  });
});

describe('the App step fails only a run that has a pull request to open', () => {
  it.each(APP_GATES)('$file: the job declares the environment its error names, and the step is behind "something changed"', (gate) => {
    const { text } = jobOf(gate);
    const lines = text.split('\n');
    const start = lines.indexOf(`  ${gate.job}:`);
    expect(start, 'the job is in the file').toBeGreaterThan(-1);
    const end = lines.findIndex((line, index) => index > start && /^ {2}[\w-]+:\s*$/.test(line));
    // Only the job's own keys, four spaces in: its condition and its environment.
    const ownKeys = lines.slice(start + 1, end === -1 ? undefined : end).filter((line) => /^ {4}[\w-]+:/.test(line));
    expect(ownKeys).toContain(`    environment: ${gate.environment}`);
    const step = callOf(gate);
    const jobIf = ownKeys.find((line) => line.startsWith('    if:')) ?? '';
    // Either the step or the whole job waits for a change, so a run with nothing to do never reaches the test.
    const gated = /steps\.changed\.outputs\.changed == 'true'/.test(step.if ?? '') || /needs\.[\w-]+\.outputs\.(changed == 'true'|sets != '\[\]')/.test(jobIf);
    expect(gated, 'the step runs only when something changed').toBe(true);
  });

  it.each(APP_GATES)('$file: every later step waits for armed=true, or is the clean-up that needs a token', (gate) => {
    const { job } = jobOf(gate);
    const called = job.steps.findIndex((s) => s.name === (gate.shared ? APP_TOKEN_CALL : gate.step));
    expect(called, 'the step that asks is in the job').toBeGreaterThan(-1);
    const after = job.steps.slice(called + 1);
    expect(after.length).toBeGreaterThan(0);
    // The token is the output of the step that minted it: the job's own `token` step, or its call of the shared action (`app`).
    const cleanUp = `always() && steps.${gate.shared ? 'app' : 'token'}.outputs.token != ''`;
    for (const step of after) {
      // `always()` runs after a failure, so that step must ask for a token, which a failed App step never mints.
      const waits = step.if === "steps.app.outputs.armed == 'true'" || step.if === cleanUp;
      expect(waits, `"${step.name}" has if: ${step.if}`).toBe(true);
    }
  });
});

describe.skipIf(!bashUsable)('the step, run as a runner runs it', { timeout: 30000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'missing-secret-steps-'));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  const runStep = (gate, value, variableValue = 'made-up-id-0002') => {
    const path = (name) => join(scratch, name).replace(/\\/g, '/');
    writeFileSync(path('step.sh'), `${stepOf(gate).run}\n`);
    writeFileSync(path('output.txt'), '');
    writeFileSync(path('summary.md'), '');
    const got = spawnSync('bash', ['-e', path('step.sh')], {
      encoding: 'utf8',
      timeout: 20000,
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: path('output.txt'),
        GITHUB_STEP_SUMMARY: path('summary.md'),
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_REPOSITORY: 'example-owner/example-repo',
        [gate.secret]: value,
        ...(gate.variable ? { [gate.variable]: variableValue } : {}),
        // The shared action is told what the run found; a job's own step has it written in.
        ...(gate.shared ? { WHAT: gate.what } : {}),
      },
    });
    return { ...got, output: readFileSync(path('output.txt'), 'utf8'), summary: readFileSync(path('summary.md'), 'utf8') };
  };

  describe.each(GATES)('$file', (gate) => {
    it('goes on when the secret is set, without printing it', () => {
      const got = runStep(gate, 'made-up-value-0001');
      expect(got.status).toBe(0);
      expect(got.output).toContain('armed=true');
      expect(got.stdout + got.stderr).not.toContain('made-up-value-0001');
      expect(got.stdout).not.toContain('::error');
    });

    it('fails the run when the secret is empty, and names the secret and where it is set', () => {
      const got = runStep(gate, '');
      expect(got.status).toBe(1);
      expect(got.output).not.toContain('armed=true');
      const error = got.stdout.split('\n').find((line) => line.startsWith('::error'));
      expect(error, 'an error annotation').toBeDefined();
      expect(error).toContain(`title=${gate.secret} is not set::`);
      expect(error).toContain('https://github.com/example-owner/example-repo/settings/secrets/actions');
      expect(error).toContain('docs/standards/required-inputs.md');
      if (gate.environment) {
        // This one is started by a person waiting for an answer, so its summary says there is none.
        expect(readFileSync(join(scratch, 'summary.md'), 'utf8')).toContain('**Not checked: the TFC_TOKEN secret is empty.**');
        expect(error).toContain('https://github.com/example-owner/example-repo/settings/environments');
        expect(error).toContain(`\`${gate.environment}\``);
      } else {
        expect(error).toContain('this job declares no environment');
      }
    });
  });

  describe.each(APP_GATES)('$file ($job)', (gate) => {
    const SECRETS_PAGE = 'https://github.com/example-owner/example-repo/settings/secrets/actions';
    const VARIABLES_PAGE = 'https://github.com/example-owner/example-repo/settings/variables/actions';
    const ENVIRONMENTS_PAGE = 'https://github.com/example-owner/example-repo/settings/environments';

    it('goes on when the key and the id are set, without printing either', () => {
      const got = runStep(gate, 'made-up-value-0001');
      expect(got.status).toBe(0);
      expect(got.output).toContain('armed=true');
      expect(got.stdout + got.stderr + got.summary).not.toMatch(/made-up-(value-0001|id-0002)/);
      expect(got.stdout).not.toContain('::error');
    });

    it.each([
      { name: 'the key is empty', key: '', id: 'made-up-id-0002', names: 'Empty here: the secret MANIFEST_APP_PRIVATE_KEY.' },
      { name: 'the id is empty', key: 'made-up-value-0001', id: '', names: 'Empty here: the variable MANIFEST_APP_ID.' },
      { name: 'both are empty', key: '', id: '', names: 'Empty here: the secret MANIFEST_APP_PRIVATE_KEY and the variable MANIFEST_APP_ID.' },
    ])('fails the run when $name, and names what is missing and where it is set', ({ key, id, names }) => {
      const got = runStep(gate, key, id);
      expect(got.status).toBe(1);
      expect(got.output).not.toContain('armed=true');
      expect(got.stdout + got.stderr + got.summary).not.toMatch(/made-up-(value-0001|id-0002)/);
      const error = got.stdout.split('\n').find((line) => line.startsWith('::error'));
      expect(error, 'an error annotation').toBeDefined();
      expect(error).toContain('title=The App is not configured::');
      // What the run found, what did not happen, and exactly which of the two is missing.
      expect(error).toContain(`::${gate.what}, but no pull request was opened. ${names} `);
      expect(error).toContain(SECRETS_PAGE);
      expect(error).toContain(VARIABLES_PAGE);
      expect(error).toContain(ENVIRONMENTS_PAGE);
      expect(error).toContain(`\`${gate.environment}\``);
      expect(error).toContain('docs/standards/required-inputs.md');
      expect(got.summary).toContain(`**No pull request was opened.** ${gate.what}, but`);
      expect(got.summary).toContain(names);
    });
  });
});

/**
 * The catch-all: any step, in any workflow, that asks "is my credential set?"
 * and does not fail the run when the answer is no.
 *
 * Until 2026-12-26 this looked only for steps that write the output name
 * `armed=false`. A step that asks the same question under another name was
 * invisible to it: addon-image-scout.yml writes `set=false`. So the rule no
 * longer reads any output name. It has two halves.
 *
 * FIND (by reading the workflow). A step is one of these when both are true:
 *   1. its `env:` block takes at least one value from `secrets.`; and
 *   2. its `run:` script tests one of its own `env:` names that comes from
 *      `secrets.` or `vars.` for being empty, in one of the ways bash is
 *      written here: `[ -n "${NAME}" ]`, `[ -z "${NAME}" ]`, the same two
 *      with `test` in place of the brackets, or a comparison with the empty
 *      text (`[ "${NAME}" = "" ]`).
 *
 * DECIDE (by running it). The step's own bash is run with those names empty:
 * all of them at once, then each one alone, and each of those once per kind
 * of event that can start a workflow (EVENTS below), because a step may treat
 * a pull request differently from the weekly run. A run counts as "fails the
 * run" only when it ends with a non-zero exit code AND prints an `::error`
 * line that names one of the secrets or variables that were empty, so the
 * failed run says which one to set. (An error line about something else does
 * not count: a step that shrugs at its empty secret and then fails because a
 * download did would otherwise look correct.) Anything else (it passed, or it
 * stopped for some other reason) is a step that goes on, or falls over,
 * without its credential, and it must be on the TOLERANT list below with a
 * reason.
 *
 * The run is kept harmless. The script is given a made-up value for every
 * other name, folders inside a throwaway folder for the places a runner
 * offers (RUNNER_TEMP, HOME and the like), and an empty folder as its PATH
 * (the list of folders bash looks in for programs), so the only programs it
 * can start by name are the two in ALLOWED_TOOLS. A step that carries on
 * past its test and reaches for anything else (`az`, `gh`, `curl`) stops with
 * "command not found" and is therefore reported, not run for real. This is
 * not a locked box: a program written with its full path (`/usr/bin/curl`)
 * would still start. No step found today does that, and a workflow script is
 * reviewed like any other code here.
 *
 * What this cannot see, so that nobody trusts it further than it reaches:
 *   - a step that hands the secret to a script file and lets that script
 *     decide (monitor-deploy-drift.yml does, on purpose; its comment says why);
 *   - a test written in a way not listed in FIND (for example the secret
 *     copied to another name first);
 *   - an action (`uses:`) that takes the secret as an input. The one such
 *     action here, .github/actions/app-token, is covered by APP_GATES above,
 *     which run its step, and app-token-action.test.mjs holds every job that
 *     reads the App's key to it;
 *   - a branch that depends on some other input. The event is given both as
 *     GITHUB_EVENT_NAME and to any `env:` name set to
 *     `${{ github.event_name }}`; every other input gets one made-up value.
 * The DECIDE half needs bash. Where there is none (Windows without Git Bash)
 * it is skipped; CI runs on Linux, so the check always runs there.
 */
describe('every step that tests a credential for being empty fails the run, or is named here', { timeout: 120000 }, () => {
  // `onlyOn` lists the events on which the step may end without failing. The
  // test holds a listed step to it, so a step that is tolerant on a pull
  // request cannot quietly become tolerant on the weekly run as well.
  const TOLERANT = new Map([
    [
      'copilot-setup-steps.yml / copilot-setup-steps / Are the Azure identifiers resolvable here?',
      { why: 'Sets up tools for Copilot code review; without the identifiers the review runs without the Azure tools.', onlyOn: EVENTS },
    ],
    [
      'copilot-setup-steps.yml / copilot-setup-steps / Is the GitHub App configured?',
      { why: 'Sets up tools for Copilot code review; without the App the review runs without the GitHub tools.', onlyOn: EVENTS },
    ],
    [
      'addon-image-scout.yml / scout / A Docker credential for Scout is set',
      {
        why: 'On a pull request a missing Docker credential is a warning and the scan is skipped, so the check could merge before the owner stored the token; the weekly run and a manual run fail (the workflow header, "NO TOKEN YET IS NOT A PASS", and docs/runbooks/docker-scout.md).',
        onlyOn: ['pull_request'],
      },
    ],
  ]);

  const names = (step) => Object.entries(step.env).filter(([, value]) => /\b(secrets|vars)\./.test(value)).map(([name]) => name);
  const readsASecret = (step) => Object.values(step.env).some((value) => /\bsecrets\./.test(value));
  // The ways FIND knows of testing NAME for being empty. `[^\]\n]*` keeps the
  // match inside one `[ ... ]`; `(?![A-Za-z0-9_])` stops NAME matching a longer
  // name that begins the same way; `(?::-)?` allows the `${NAME:-}` spelling.
  const testedForEmpty = (step) =>
    names(step).filter((name) => {
      const ref = `"?\\$\\{?${name}(?![A-Za-z0-9_])(?::-)?\\}?"?`;
      return new RegExp(`(?:\\[|\\btest +)[^\\]\\n]*(?:-[nz] +${ref}|${ref} +!?==? +(?:""|'')|(?:""|'') +!?==? +${ref})`).test(step.run);
    });
  // The secrets and variables behind an `env:` name: `${{ secrets.A || vars.B }}` gives A and B.
  const sourcesOf = (step, name) => [...step.env[name].matchAll(/\b(?:secrets|vars)\.([A-Za-z0-9_]+)/g)].map((found) => found[1]);

  const candidates = [];
  for (const file of readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name))) {
    const text = readFileSync(join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
    for (const job of parseJobs(text)) {
      for (const step of job.steps) {
        if (!step.run || !readsASecret(step)) continue;
        const tested = testedForEmpty(step);
        if (tested.length) candidates.push({ id: `${file} / ${job.key} / ${step.name}`, step, tested });
      }
    }
  }

  it('finds the steps it is meant to find: the ones tested above that a job carries itself, and the listed ones', () => {
    const ids = candidates.map((c) => c.id);
    // A job that asks through the shared action has no such step of its own (see "What this cannot see"); the action's
    // step is run with each credential empty by the tests above.
    for (const gate of [...GATES, ...APP_GATES.filter((g) => !g.shared)]) expect(ids).toContain(`${gate.file} / ${gate.job} / ${gate.step}`);
    for (const id of TOLERANT.keys()) expect(ids, `${id} is on the TOLERANT list but is no longer a step that tests a credential; take it off`).toContain(id);
  });

  it('gives every listed step a reason', () => {
    for (const [id, { why, onlyOn }] of TOLERANT) {
      expect(why.trim().length, id).toBeGreaterThan(20);
      expect(onlyOn.length, id).toBeGreaterThan(0);
    }
  });

  describe.skipIf(!bashUsable)('run with the credential empty', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'credential-steps-'));
    afterAll(() => rmSync(scratch, { recursive: true, force: true }));
    const path = (name) => join(scratch, name).replace(/\\/g, '/');

    // An empty folder as PATH, and each allowed program offered as a bash
    // function that calls it by its full path. bash reads the file named in
    // BASH_ENV before it runs a script.
    mkdirSync(path('no-programs'));
    const prelude = ALLOWED_TOOLS.map((tool) => {
      const where = spawnSync('bash', ['-c', `type -P ${tool}`], { encoding: 'utf8' }).stdout.trim();
      return where ? `${tool}() { "${where}" "$@"; }` : '';
    }).join('\n');
    writeFileSync(path('prelude.sh'), `${prelude}\n`);

    /** The events on which this step, with `empty` names empty, does not fail the run with an error line. */
    const goesOn = (step, empty) =>
      EVENTS.filter((event) => {
        writeFileSync(path('step.sh'), `${step.run}\n`);
        writeFileSync(path('output.txt'), '');
        writeFileSync(path('summary.md'), '');
        const env = {
          PATH: path('no-programs'),
          BASH_ENV: path('prelude.sh'),
          GITHUB_OUTPUT: path('output.txt'),
          GITHUB_STEP_SUMMARY: path('summary.md'),
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'example-owner/example-repo',
          GITHUB_EVENT_NAME: event,
          GITHUB_RUN_ID: '1',
          GITHUB_SHA: '0000000000000000000000000000000000000000',
          GITHUB_REF: 'refs/heads/main',
          GITHUB_REF_NAME: 'main',
          GITHUB_WORKFLOW: 'made-up workflow',
          GITHUB_ACTOR: 'example-owner',
          GITHUB_ENV: path('env.txt'),
          GITHUB_PATH: path('path.txt'),
          GITHUB_WORKSPACE: scratch,
          RUNNER_TEMP: scratch,
          HOME: scratch,
          TMPDIR: scratch,
        };
        for (const [name, value] of Object.entries(step.env)) {
          if (empty.includes(name)) env[name] = '';
          else env[name] = /^\$\{\{\s*github\.event_name\s*\}\}$/.test(value) ? event : 'made-up-value-0001';
        }
        // bash is started by its full path, because the PATH above holds nothing.
        const got = spawnSync(BASH, ['-e', path('step.sh')], { encoding: 'utf8', timeout: 20000, cwd: scratch, env });
        // The error line must name a secret or variable that was empty in this run.
        const emptied = empty.flatMap((name) => sourcesOf(step, name));
        const errors = (got.stdout ?? '').split('\n').filter((line) => line.startsWith('::error'));
        const failedWithAReason = got.status !== 0 && got.status !== null && errors.some((line) => emptied.some((source) => line.includes(source)));
        return !failedWithAReason;
      });

    it('the two programs a step may start are found, so a missing one is not mistaken for a tolerant step', () => {
      expect(prelude.split('\n').filter(Boolean)).toHaveLength(ALLOWED_TOOLS.length);
    });

    it('finds no step outside the list that goes on without its credential, and holds each listed step to its events', () => {
      const found = new Map();
      for (const { id, step, tested } of candidates) {
        const events = new Set();
        // All empty at once, then each one alone.
        for (const empty of [tested, ...(tested.length > 1 ? tested.map((name) => [name]) : [])]) {
          for (const event of goesOn(step, empty)) events.add(event);
        }
        if (events.size) found.set(id, [...events].sort());
      }
      const expected = new Map([...TOLERANT].map(([id, { onlyOn }]) => [id, [...onlyOn].sort()]));
      // A step in `found` and not in `expected` is new: make it fail the run
      // with an `::error` line when its credential is empty, or add it to
      // TOLERANT with the reason it may go on.
      expect(Object.fromEntries([...found].sort())).toEqual(Object.fromEntries([...expected].sort()));
    });
  });
});
