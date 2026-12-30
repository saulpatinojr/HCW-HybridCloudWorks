/**
 * One way to get the App's token.
 *
 * Seven jobs open a pull request as the repository's GitHub App. Each carried
 * its own copy of the same two steps: "is the App configured?" and "mint the
 * token". The copies now live once, in .github/actions/app-token (a composite
 * action: a list of steps that runs inside the job that calls it).
 *
 * This test holds three things:
 *   1. the action itself: it runs nothing but its own two steps, never writes
 *      an input into a script, and masks the token before it writes it;
 *   2. every workflow that reads the App's key hands it to that action, from
 *      a job that keeps what the copies had (the `automation` environment,
 *      read-only permissions, Node.js set up first, the token revoked last),
 *      or is named in EXCEPTIONS with its reason;
 *   3. every workflow that opens a pull request reads the key, so none can
 *      open one some other way without being seen here.
 *
 * What the action's first step does with an empty key or id is run, as a
 * runner runs it, by missing-secret-steps.test.mjs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS = fileURLToPath(new URL('../.github/workflows/', import.meta.url));
const ACTION_FILE = fileURLToPath(new URL('../.github/actions/app-token/action.yml', import.meta.url));
const USES = './.github/actions/app-token';
const KEY = 'secrets.MANIFEST_APP_PRIVATE_KEY';

/**
 * Workflows that read the App's key without the shared action, each with the
 * reason. A name here that no longer reads the key itself fails the test, so
 * the list cannot outlive its reason.
 */
const EXCEPTIONS = {
  'lab-supply-chain.yml': 'Not moved yet: each workflow moves in its own commit, so each can be undone alone.',
  'publish-content-manifest.yml': 'Not moved yet: each workflow moves in its own commit, so each can be undone alone.',
  'publish-lab-image.yml':
    'Left on its own copy on 2026-12-30: other work was changing this file the day the shared action was added. It moves the same way as the rest.',
  'update-avm-versions.yml': 'Not moved yet: each workflow moves in its own commit, so each can be undone alone.',
  'update-learn-catalogue.yml': 'Not moved yet: each workflow moves in its own commit, so each can be undone alone.',
  'update-version-floors.yml': 'Not moved yet: each workflow moves in its own commit, so each can be undone alone.',
};

/** The ways a workflow here opens a pull request: the GitHub CLI, or one of the two scripts that call the API. */
const OPENS_A_PULL_REQUEST = /gh pr create|open-lab-pin-pr\.mjs --set|open-manifest-pr\.mjs/;

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const workflows = readdirSync(WORKFLOWS)
  .filter((file) => /\.ya?ml$/.test(file))
  .sort()
  .map((file) => ({ file, text: read(WORKFLOWS + file) }));
/** A workflow's text without its comments, so a script named in a comment does not count as a use. */
const code = (text) =>
  text
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
const readers = workflows.filter(({ text }) => code(text).includes(KEY));
const shared = readers.filter(({ file }) => !(file in EXCEPTIONS));

describe('.github/actions/app-token', () => {
  const text = read(ACTION_FILE);
  const action = parse(text);
  const steps = action.runs.steps;

  it('is a composite action with the two steps the jobs used to carry, and takes nothing but the id, the key and what was found', () => {
    expect(action.runs.using).toBe('composite');
    expect(steps.map((step) => step.name)).toEqual(['Is the App configured?', 'Mint an App installation token']);
    expect(Object.keys(action.inputs)).toEqual(['app-id', 'private-key', 'what']);
    expect(action.outputs.armed.value).toBe('${{ steps.app.outputs.armed }}');
    expect(action.outputs.token.value).toBe('${{ steps.token.outputs.token }}');
  });

  it('runs no other action, so it adds nothing to pin', () => {
    for (const step of steps) {
      expect(step.uses, step.name).toBeUndefined();
      expect(step.shell, step.name).toBe('bash');
    }
  });

  it('never writes an input into a script: each one reaches bash as an environment variable', () => {
    for (const step of steps) expect(step.run, step.name).not.toContain('${{');
    expect(steps[0].env).toEqual({ MANIFEST_APP_PRIVATE_KEY: '${{ inputs.private-key }}', MANIFEST_APP_ID: '${{ inputs.app-id }}', WHAT: '${{ inputs.what }}' });
    expect(steps[1].env).toEqual({ GITHUB_APP_ID: '${{ inputs.app-id }}', GITHUB_APP_PRIVATE_KEY: '${{ inputs.private-key }}', GITHUB_REPOSITORY: '${{ github.repository }}' });
  });

  it('mints with the repository script, and masks the token before it is written anywhere', () => {
    const mint = steps[1].run;
    expect(mint).toContain('token=$(node scripts/github-app-token.mjs)');
    const mask = mint.indexOf('echo "::add-mask::${token}"');
    expect(mask).toBeGreaterThan(-1);
    expect(mask).toBeLessThan(mint.indexOf('token=${token}'));
    // The token is written once, to the step's output, and the key never.
    expect(mint.match(/\$\{?token\}?/g)).toHaveLength(2);
    expect(text).not.toMatch(/echo[^\n]*GITHUB_APP_PRIVATE_KEY|echo[^\n]*\$\{?MANIFEST_APP_PRIVATE_KEY/);
  });
});

describe('every job that reads the App\'s key gets its token from the shared action', () => {
  it('finds the workflows that read the key', () => {
    expect(readers.length).toBeGreaterThan(0);
    expect(shared.length).toBeGreaterThan(0);
  });

  it.each(shared)('$file: the key is read once, as the action\'s input', ({ text }) => {
    const lines = code(text).split('\n').filter((line) => line.includes(KEY));
    expect(lines.map((line) => line.trim())).toEqual(['private-key: ${{ secrets.MANIFEST_APP_PRIVATE_KEY }}']);
    // And the script that mints is not called here any more: only its clean-up is.
    expect(code(text).match(/node scripts\/github-app-token\.mjs[^\n]*/g)).toEqual(['node scripts/github-app-token.mjs --revoke']);
  });

  it.each(shared)('$file: the calling job keeps its environment, its read-only permissions, Node.js first and the revoke last', ({ file, text }) => {
    const jobs = Object.entries(parse(text).jobs).filter(([, job]) => (job.steps ?? []).some((step) => step.uses === USES));
    expect(jobs.map(([name]) => name), `${file} calls the action from one job`).toHaveLength(1);
    const [, job] = jobs[0];
    expect(job.environment).toBe('automation');
    expect(job.permissions).toEqual({ contents: 'read' });

    const at = job.steps.findIndex((step) => step.uses === USES);
    const call = job.steps[at];
    expect(call.id).toBe('app');
    expect(Object.keys(call.with)).toEqual(['app-id', 'private-key', 'what']);
    expect(call.with['app-id']).toBe('${{ vars.MANIFEST_APP_ID }}');
    expect(String(call.with.what).trim()).not.toBe('');

    // The action runs `node`; the job's own version of it is set up before, and also after a failure, for the revoke.
    const node = job.steps.findIndex((step) => /^actions\/setup-node@[0-9a-f]{40}$/.test(step.uses ?? ''));
    expect(node).toBeGreaterThan(-1);
    expect(node).toBeLessThan(at);
    expect(job.steps[node].if).toBe('${{ always() }}');
    // The checkout the action is read from never keeps the job's own token.
    const checkout = job.steps.find((step) => /^actions\/checkout@[0-9a-f]{40}$/.test(step.uses ?? ''));
    expect(checkout.with['persist-credentials']).toBe(false);

    const last = job.steps.at(-1);
    expect(last.name).toBe('Revoke the installation token');
    expect(last.if).toBe("always() && steps.app.outputs.token != ''");
    expect(last.env).toEqual({ GITHUB_APP_TOKEN: '${{ steps.app.outputs.token }}' });
    expect(last.run).toBe('node scripts/github-app-token.mjs --revoke');

    // The token reaches a later step only through `env:`, never written into a script.
    for (const step of job.steps.slice(at + 1)) expect(step.run ?? '', step.name).not.toContain('steps.app.outputs.token');
    expect(text).not.toContain('steps.token.outputs');
  });

  it('every exception still reads the key itself, and says why', () => {
    for (const [file, reason] of Object.entries(EXCEPTIONS)) {
      const found = readers.find((reader) => reader.file === file);
      expect(found, `${file} is listed as an exception but does not read the key`).toBeDefined();
      expect(found.text, `${file} is listed as an exception but calls the shared action; take it off the list`).not.toContain(`uses: ${USES}`);
      expect(reason.trim().length, file).toBeGreaterThan(20);
    }
  });

  it('every workflow that opens a pull request reads the key, so it is one of the workflows above', () => {
    const openers = workflows.filter(({ text }) => OPENS_A_PULL_REQUEST.test(code(text))).map(({ file }) => file);
    expect(openers.length).toBeGreaterThan(0);
    expect(openers.filter((file) => !readers.some((reader) => reader.file === file))).toEqual([]);
  });
});
