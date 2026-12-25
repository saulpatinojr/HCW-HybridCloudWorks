/**
 * A missing secret fails the run.
 *
 * Six jobs begin by asking "is my secret set?". Until this test, an empty
 * secret printed a notice, skipped the real work and ended green. That was
 * right before the estate was deployed. Since then it meant that a secret
 * someone deleted, renamed, or moved to an environment the job does not
 * declare stopped a production monitor without one red run:
 * check-workflow-health.mjs reads run results, so it saw a healthy workflow.
 *
 * These tests run each "is it set?" step's own bash, as a runner does, and
 * hold it to two answers: set means go on, empty means a red run whose error
 * names the secret and the page where it is set. No secret's value is read
 * here; the step is given a made-up one.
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

const stepOf = ({ file, job, step }) => {
  const text = readFileSync(join(WORKFLOWS, file), 'utf8').replace(/\r\n/g, '\n');
  return parseJobs(text)
    .find((j) => j.key === job)
    ?.steps.find((s) => s.name === step);
};

// On Windows only a Git Bash (MSYSTEM set) is the bash these steps are written for.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) && spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

describe('each job that needs a secret asks for it in a step that reads it from `secrets`', () => {
  it.each(GATES)('$file: "$step" reads $secret', (gate) => {
    const step = stepOf(gate);
    expect(step, 'the step exists').toBeDefined();
    expect(step.env[gate.secret]).toBe(`\${{ secrets.${gate.secret} }}`);
    // The value is only tested for being empty; it is never printed.
    expect(step.run).not.toMatch(new RegExp(`echo[^\\n]*"\\$\\{?${gate.secret}\\}?"`));
  });
});

describe.skipIf(!bashUsable)('the step, run as a runner runs it', { timeout: 30000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'missing-secret-steps-'));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  const runStep = (gate, value) => {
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
      },
    });
    return { ...got, output: readFileSync(path('output.txt'), 'utf8') };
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
});

describe('every other step that goes on without its secret is named here', () => {
  // These steps also write `armed=false` and end green. They were not changed
  // with the six above: each opens a pull request or sets up a review tool,
  // none is a production monitor, and whether they should fail too is the
  // owner's decision (asked on the pull request that added this test). The
  // list is here so that a new step of this shape is argued for, not missed.
  // It sees only steps that write `armed=false`. A step that tests a secret
  // under another name (addon-image-scout.yml writes `set=false`) is outside it.
  const APP = 'Opens a pull request with the repository App; without the App it warns and opens none.';
  const TOLERANT = new Map([
    ['cloudflare-ranges.yml / pull-request / Is the App configured?', APP],
    ['lab-supply-chain.yml / pull-request / Is the App configured?', APP],
    ['publish-content-manifest.yml / commit / Is the App configured?', APP],
    ['publish-lab-image.yml / pin-pull-request / Is the App configured?', APP],
    ['update-avm-versions.yml / commit / Is the App configured?', APP],
    ['update-learn-catalogue.yml / commit / Is the App configured?', APP],
    ['update-version-floors.yml / commit / Is the App configured?', APP],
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
