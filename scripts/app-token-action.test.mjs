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
 *
 * One thing no test here can run: whether a value the action hides from the
 * log still reaches the calling job as the action's output. A stand-in action
 * with no credential (.github/actions/app-token-proof) and a small workflow
 * (.github/workflows/app-token-proof.yml) show that on a pull request. The
 * last block below keeps the stand-in the same shape as the real action.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS = fileURLToPath(new URL('../.github/workflows/', import.meta.url));
const ACTION_FILE = fileURLToPath(new URL('../.github/actions/app-token/action.yml', import.meta.url));
const PROOF_ACTION_FILE = fileURLToPath(new URL('../.github/actions/app-token-proof/action.yml', import.meta.url));
const PROOF_WORKFLOW = 'app-token-proof.yml';
const PROOF_USES = './.github/actions/app-token-proof';
/**
 * The note every call of the two actions carries, on the `uses:` line itself. zizmor (the workflow scanner) asks for
 * GitHub's newer `$/...` way of naming an action in the same repository; the pinned actionlint refuses that form, so the
 * calls keep `./` and say so to zizmor in its own inline form. docs/security/scanner-triage.md has the row.
 */
const SCANNER_NOTE = '# zizmor: ignore[self-repository] actionlint 1.7.12 rejects $/ (docs/security/scanner-triage.md)';
const TRIAGE = fileURLToPath(new URL('../docs/security/scanner-triage.md', import.meta.url));
const USES = './.github/actions/app-token';
const KEY = 'secrets.MANIFEST_APP_PRIVATE_KEY';

/**
 * Workflows that read the App's key without the shared action, each with the
 * reason. A name here that no longer reads the key itself fails the test, so
 * the list cannot outlive its reason.
 */
const EXCEPTIONS = {
  'publish-lab-image.yml':
    'Left on its own copy on 2026-12-30: other work was changing this file the day the shared action was added. It moves the same way as the rest.',
};

/**
 * The ways a workflow here opens a pull request: the GitHub CLI's own command, the CLI calling the API's `pulls` route
 * (`gh api repos/<owner>/<repo>/pulls`, which opens one when it sends fields; a line that only reads is caught too,
 * and reading the key is then the price of being looked at), or one of the two scripts that call the API.
 */
const OPENS_A_PULL_REQUEST = /gh pr create|gh api\b[^\n]*\/pulls\b|open-lab-pin-pr\.mjs --set|open-manifest-pr\.mjs/;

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
    // Exactly two outputs: a third would be a new way for something to leave the action.
    expect(Object.keys(action.outputs)).toEqual(['armed', 'token']);
    expect(action.outputs.armed.value).toBe('${{ steps.app.outputs.armed }}');
    expect(action.outputs.token.value).toBe('${{ steps.token.outputs.token }}');
    expect(Object.keys(action.runs)).toEqual(['using', 'steps']);
  });

  it('gives each step only a name, an id, a shell, its environment and its script', () => {
    // So a step cannot be made to carry on after a failure (continue-on-error), to run only sometimes (if), or to run
    // somewhere else (working-directory) without this test being changed in the same pull request.
    expect(steps.map((step) => step.id)).toEqual(['app', 'token']);
    for (const step of steps) expect(Object.keys(step), step.name).toEqual(['name', 'id', 'shell', 'env', 'run']);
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

  it('knows a pull request opened through the API route as well as through the command', () => {
    expect(OPENS_A_PULL_REQUEST.test('gh pr create --base main')).toBe(true);
    expect(OPENS_A_PULL_REQUEST.test('gh api "repos/${GITHUB_REPOSITORY}/pulls" -f title=x -f head=y -f base=main')).toBe(true);
    expect(OPENS_A_PULL_REQUEST.test('gh api -X POST repos/example-owner/example-repo/pulls -f title=x')).toBe(true);
    expect(OPENS_A_PULL_REQUEST.test('node scripts/open-lab-pin-pr.mjs --set host')).toBe(true);
    // Only printing a set's paths opens nothing.
    expect(OPENS_A_PULL_REQUEST.test('node scripts/open-lab-pin-pr.mjs --paths host')).toBe(false);
    expect(OPENS_A_PULL_REQUEST.test('gh api repos/example-owner/example-repo/issues')).toBe(false);
  });

  it('every workflow that opens a pull request reads the key, so it is one of the workflows above', () => {
    const openers = workflows.filter(({ text }) => OPENS_A_PULL_REQUEST.test(code(text))).map(({ file }) => file);
    expect(openers.length).toBeGreaterThan(0);
    expect(openers.filter((file) => !readers.some((reader) => reader.file === file))).toEqual([]);
  });
});

describe('.github/actions/app-token-proof: the stand-in keeps the real action\'s shape, and holds no credential', () => {
  const real = parse(read(ACTION_FILE));
  const proofText = read(PROOF_ACTION_FILE);
  const proof = parse(proofText);

  it('maps the same outputs, from steps with the same names and ids', () => {
    const values = (action) => Object.fromEntries(Object.entries(action.outputs).map(([name, output]) => [name, output.value]));
    expect(values(proof)).toEqual(values(real));
    expect(proof.runs.using).toBe(real.runs.using);
    const shape = (action) => action.runs.steps.map((step) => ({ name: step.name, id: step.id, shell: step.shell }));
    expect(shape(proof)).toEqual(shape(real));
  });

  it('hides its value before writing it, in the same two lines as the real action', () => {
    const lines = (action) => action.runs.steps[1].run.split('\n').filter((line) => /add-mask|GITHUB_OUTPUT/.test(line));
    expect(lines(proof)).toEqual(lines(real));
    expect(proof.runs.steps[0].run).toContain('echo "armed=true" >> "$GITHUB_OUTPUT"');
  });

  it('reads no input, no secret and no variable, and runs no other action', () => {
    expect(proof.inputs).toBeUndefined();
    expect(code(proofText)).not.toMatch(/\b(secrets|vars|inputs|env)\./);
    for (const step of proof.runs.steps) {
      expect(Object.keys(step), step.name).toEqual(['name', 'id', 'shell', 'run']);
      expect(step.run, step.name).not.toContain('${{');
      expect(step.run, step.name).not.toMatch(/github-app-token|\bcurl\b|\bgh\b/);
    }
  });

  it('is called only by the proof workflow, which holds no secret and can write nothing', () => {
    const callers = workflows.filter(({ text }) => code(text).includes(PROOF_USES)).map(({ file }) => file);
    expect(callers).toEqual([PROOF_WORKFLOW]);
    const text = workflows.find(({ file }) => file === PROOF_WORKFLOW).text;
    const workflow = parse(text);
    expect(code(text)).not.toMatch(/\b(secrets|vars)\./);
    // It never calls the real action, which needs the key.
    expect(Object.values(workflow.jobs).flatMap((job) => job.steps).filter((step) => step.uses === USES)).toEqual([]);
    expect(Object.keys(workflow.on)).toEqual(['pull_request', 'workflow_dispatch']);
    // It runs when either action or the workflow itself changes.
    expect(workflow.on.pull_request.paths).toEqual(['.github/actions/app-token/**', '.github/actions/app-token-proof/**', `.github/workflows/${PROOF_WORKFLOW}`]);
    expect(workflow.permissions).toEqual({ contents: 'read' });
    const [job] = Object.values(workflow.jobs);
    expect(Object.keys(workflow.jobs)).toHaveLength(1);
    expect(job.permissions).toEqual({ contents: 'read' });
    expect(job.environment).toBeUndefined();
    expect(job['timeout-minutes']).toBeGreaterThan(0);
  });

  it('the proof workflow tests the two conditions the updaters use, word for word', () => {
    const [job] = Object.values(parse(workflows.find(({ file }) => file === PROOF_WORKFLOW).text).jobs);
    const call = job.steps.findIndex((step) => step.uses === PROOF_USES);
    expect(job.steps[call].id).toBe('app');
    const conditions = job.steps.slice(call + 1).map((step) => step.if);
    expect(conditions).toContain("steps.app.outputs.armed == 'true'");
    expect(conditions).toContain("always() && steps.app.outputs.token != ''");
    // The value is handed over through `env:`, as the updaters do, and no script prints it.
    for (const step of job.steps) expect(step.run ?? '', step.name).not.toMatch(/steps\.app\.outputs\.token|echo[^\n]*\$\{?TOKEN\}?[^#]/);
  });
});

describe('the scanner note on each call of the two actions', () => {
  // Every line of every workflow that names an action by a path in this repository.
  const calls = workflows.flatMap(({ file, text }) =>
    text
      .split('\n')
      .filter((line) => /^\s*(- )?uses:\s+\.\//.test(line))
      .map((line) => ({ file, line: line.trim() })),
  );

  it('is on every such line, whole, and each line names one of the two actions', () => {
    expect(calls.length).toBeGreaterThan(0);
    for (const { file, line } of calls) {
      const path = file === PROOF_WORKFLOW ? PROOF_USES : USES;
      expect(line, file).toBe(`uses: ${path} ${SCANNER_NOTE}`);
    }
    // One call in each workflow that reads the key through the action, and one in the proof.
    expect(calls.map(({ file }) => file).sort()).toEqual([...shared.map(({ file }) => file), PROOF_WORKFLOW].sort());
  });

  it('silences that one audit on those lines and nowhere else', () => {
    const noted = workflows.flatMap(({ file, text }) => text.split('\n').filter((line) => /zizmor:\s*ignore\[[^\]]*self-repository/.test(line)).map((line) => ({ file, line: line.trim() })));
    expect(noted).toEqual(calls);
    for (const actionFile of [ACTION_FILE, PROOF_ACTION_FILE]) expect(code(read(actionFile))).not.toMatch(/zizmor:\s*ignore/);
  });

  it('is recorded on the scanner triage page, with the day to take it off', () => {
    const page = read(TRIAGE);
    expect(page).toContain('### self-repository (7, low): silenced on the line');
    expect(page).toContain('# zizmor: ignore[self-repository]');
    expect(page).toContain('**When to take it off.**');
  });
});
