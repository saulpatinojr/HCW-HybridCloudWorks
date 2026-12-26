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
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseJobs } from './lib/workflow-text.mjs';

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');

/**
 * Each job that needs a secret before it can do anything: the file, the job
 * and step that ask, the secret, and `environment` when the job declares one
 * (the secret may then be an environment secret, so the error names both pages).
 */
const GATES = [
  { file: 'monitor-functions-registered.yml', job: 'armed', step: 'Is the READER_CLIENT_ID secret set?', secret: 'READER_CLIENT_ID' },
  { file: 'monitor-unresolved-secrets.yml', job: 'armed', step: 'Is the READER_CLIENT_ID secret set?', secret: 'READER_CLIENT_ID' },
  { file: 'verify-alert-state.yml', job: 'armed', step: 'Is the ALERT_READER_CLIENT_ID secret set?', secret: 'ALERT_READER_CLIENT_ID' },
  { file: 'remove-ci-access-windows.yml', job: 'armed', step: 'Is the MANIFEST_WINDOW_CLIENT_ID secret set?', secret: 'MANIFEST_WINDOW_CLIENT_ID' },
  { file: 'publish-content-manifest.yml', job: 'armed', step: 'Is the MANIFEST_WINDOW_CLIENT_ID secret set?', secret: 'MANIFEST_WINDOW_CLIENT_ID' },
  { file: 'tfc-plan-check.yml', job: 'check', step: 'Is the token set?', secret: 'TFC_TOKEN', environment: 'automation' },
];

/**
 * The seven jobs that open a pull request with the repository's GitHub App.
 * Each needs the App's key (a secret) and the App's id (a variable), and each
 * declares the `automation` environment. `what` is how the error begins: what
 * the run found, before it says that no pull request was opened. Each row is
 * written out in full, with no shared object spread in, so that the CI filter
 * guard (ci-filters.test.mjs) can follow which workflow files this test reads.
 */
const APP_GATES = [
  { file: 'cloudflare-ranges.yml', job: 'pull-request', what: 'The Cloudflare ranges moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'lab-supply-chain.yml', job: 'pull-request', what: 'A pin moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'publish-content-manifest.yml', job: 'commit', what: 'The manifest changed', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'publish-lab-image.yml', job: 'pin-pull-request', what: 'New digests were published', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'update-avm-versions.yml', job: 'commit', what: 'A pin moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'update-learn-catalogue.yml', job: 'commit', what: 'The catalogue changed', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
  { file: 'update-version-floors.yml', job: 'commit', what: 'A floor moved', step: 'Is the App configured?', secret: 'MANIFEST_APP_PRIVATE_KEY', variable: 'MANIFEST_APP_ID', environment: 'automation' },
];

const jobOf = ({ file, job }) => {
  const text = readFileSync(join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
  return { text, job: parseJobs(text).find((j) => j.key === job) };
};
const stepOf = (gate) => jobOf(gate).job?.steps.find((s) => s.name === gate.step);

// On Windows only a Git Bash (MSYSTEM set) is the bash these steps are written for.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) && spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

describe('each job that needs a secret asks for it in a step that reads it from `secrets`', () => {
  it.each([...GATES, ...APP_GATES])('$file: "$step" reads $secret', (gate) => {
    const step = stepOf(gate);
    expect(step, 'the step exists').toBeDefined();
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
    const { text, job } = jobOf(gate);
    const lines = text.split('\n');
    const start = lines.indexOf(`  ${gate.job}:`);
    expect(start, 'the job is in the file').toBeGreaterThan(-1);
    const end = lines.findIndex((line, index) => index > start && /^ {2}[\w-]+:\s*$/.test(line));
    // Only the job's own keys, four spaces in: its condition and its environment.
    const ownKeys = lines.slice(start + 1, end === -1 ? undefined : end).filter((line) => /^ {4}[\w-]+:/.test(line));
    expect(ownKeys).toContain(`    environment: ${gate.environment}`);
    const step = job.steps.find((s) => s.name === gate.step);
    const jobIf = ownKeys.find((line) => line.startsWith('    if:')) ?? '';
    // Either the step or the whole job waits for a change, so a run with nothing to do never reaches the test.
    const gated = /steps\.changed\.outputs\.changed == 'true'/.test(step.if ?? '') || /needs\.[\w-]+\.outputs\.(changed == 'true'|sets != '\[\]')/.test(jobIf);
    expect(gated, 'the step runs only when something changed').toBe(true);
  });

  it.each(APP_GATES)('$file: every later step waits for armed=true, or is the clean-up that needs a token', (gate) => {
    const { job } = jobOf(gate);
    const after = job.steps.slice(job.steps.findIndex((s) => s.name === gate.step) + 1);
    expect(after.length).toBeGreaterThan(0);
    for (const step of after) {
      // `always()` runs after a failure, so that step must ask for a token, which a failed App step never mints.
      const waits = step.if === "steps.app.outputs.armed == 'true'" || step.if === "always() && steps.token.outputs.token != ''";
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

describe('every other step that goes on without its secret is named here', () => {
  // These two steps also write `armed=false` and end green, on purpose: they
  // set up tools for Copilot code review, the review still runs without the
  // tools, and a failed setup would be reported on every pull request. (The
  // seven "Is the App configured?" steps were on this list until 2026-12-26,
  // when the brief for the follow-up to #2371 recorded the owner's decision
  // that they should fail too; they are tested above.) The list is here so
  // that a new step of this shape is argued for, not missed.
  // It sees only steps that write `armed=false`. A step that tests a secret
  // under another name (addon-image-scout.yml writes `set=false`) is outside it.
  const TOLERANT = new Map([
    ['copilot-setup-steps.yml / copilot-setup-steps / Are the Azure identifiers resolvable here?', 'Sets up tools for Copilot code review; without the identifiers the review runs without the Azure tools.'],
    ['copilot-setup-steps.yml / copilot-setup-steps / Is the GitHub App configured?', 'Sets up tools for Copilot code review; without the App the review runs without the GitHub tools.'],
  ]);

  it('finds no step outside the two lists that writes armed=false and ends green', () => {
    const found = [];
    for (const file of readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name))) {
      const text = readFileSync(join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
      if (!text.includes('armed=false')) continue;
      for (const job of parseJobs(text)) {
        for (const step of job.steps) {
          if (!step.run?.includes('armed=false')) continue;
          // `exit 1` must come after armed=false and before the `fi` that ends that branch.
          const failsWhenEmpty = /armed=false(?:(?!\n\s*fi\b)[\s\S])*?\n\s*exit 1\n/.test(`${step.run}\n`);
          if (!failsWhenEmpty) found.push(`${file} / ${job.key} / ${step.name}`);
        }
      }
    }
    expect(found.sort()).toEqual([...TOLERANT.keys()].sort());
  });
});
