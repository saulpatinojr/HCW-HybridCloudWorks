/**
 * Tests for the "Check the plan" and "Report" steps of tfc-plan-check.yml.
 *
 * The job reads a run in HCP Terraform (the service that runs Terraform) and
 * tells the owner whether its plan is only the known diff. Its headline once
 * said "Safe to confirm" about a run nobody was being asked to confirm: with
 * the inputs blank it reads the newest run, and started a moment after a
 * merge, that is the run before the one the owner is about to confirm.
 *
 * These tests run the steps' own bash, with a stand-in for node, and hold
 * each outcome to its headline and to whether the job ends green or red.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { runLines } from './lib/tfc-run-select.mjs';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const WORKFLOW = read('../.github/workflows/tfc-plan-check.yml');

const indentOf = (line) => line.length - line.trimStart().length;

/** The `run: |` script of the step with this name, dedented; '' if it has none. */
function stepScript(name) {
  const lines = WORKFLOW.split('\n');
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  if (start < 0) return '';
  const next = lines.findIndex((l, i) => i > start && /^\s*- name: /.test(l));
  const runAt = lines.findIndex((l, i) => i > start && (next < 0 || i < next) && /^\s*run: \|\s*$/.test(l));
  if (runAt < 0) return '';
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() && indentOf(line) <= indentOf(lines[runAt])) break;
    body.push(line);
  }
  const indent = Math.min(...body.filter((l) => l.trim()).map(indentOf));
  return body.map((l) => l.slice(indent)).join('\n');
}

const run = (status) => ({
  id: 'run-KqAcgGBXrFkcYP76',
  attributes: { status, message: 'Merge #1\nsecond line', 'created-at': '2026-12-25T10:00:00Z' },
});

describe('what the checker prints about the run', () => {
  it('prints both lines the workflow reads, for a plan that is waiting', () => {
    const lines = runLines(run('planned'), 'latest');
    expect(lines).toContain('awaiting-decision: yes');
    expect(lines).toContain('selected-by: latest');
    expect(lines.join('\n')).not.toContain('NOTE');
  });

  it('keeps only the first line of the run message', () => {
    expect(runLines(run('planned'), 'run')).toContain('message : Merge #1');
  });

  it.each(['applied', 'planning'])('says nothing was checked for a waiting plan when the newest run is %s', (status) => {
    const text = runLines(run(status), 'latest').join('\n');
    expect(text).toContain('awaiting-decision: no');
    expect(text).toContain('nothing below is a verdict on a plan you are about to confirm');
    expect(text).toContain('start this check again');
  });

  it('says a finished run is history and a running one is not final', () => {
    expect(runLines(run('applied'), 'run').join('\n')).toContain('already finished');
    expect(runLines(run('planning'), 'run').join('\n')).toContain('still running');
  });

  it('reads a plan-only run that finished as not waiting', () => {
    expect(runLines(run('planned_and_finished'), 'latest')).toContain('awaiting-decision: no');
  });

  // HashiCorp's run states include some this file's list does not name where a
  // run can still be confirmed; the run then says so itself in `actions`.
  const withActions = (status, actions) => ({ ...run(status), attributes: { ...run(status).attributes, actions } });

  it.each(['post_plan_completed', 'tf_policy_checked', 'planned_and_saved', 'a_state_added_later'])(
    'reads a run in %s as waiting when HCP Terraform says it can be confirmed',
    (status) => {
      const lines = runLines(withActions(status, { 'is-confirmable': true }), 'latest');
      expect(lines).toContain('awaiting-decision: yes');
      expect(lines.join('\n')).not.toContain('NOTE');
    }
  );

  it.each([
    ['is false', { 'is-confirmable': false }],
    ['is the text "true", not the boolean', { 'is-confirmable': 'true' }],
    ['is missing', {}],
    ['has no actions at all', undefined],
  ])('reads a run outside the list as not waiting when is-confirmable %s', (_name, actions) => {
    expect(runLines(withActions('post_plan_completed', actions), 'latest')).toContain('awaiting-decision: no');
    expect(runLines(withActions('applied', actions), 'latest')).toContain('awaiting-decision: no');
  });

  it('still reads a state on the list as waiting when is-confirmable is false or missing', () => {
    expect(runLines(withActions('policy_override', { 'is-confirmable': false }), 'latest')).toContain('awaiting-decision: yes');
    expect(runLines(run('planned'), 'latest')).toContain('awaiting-decision: yes');
  });

  it('cannot be made to print a second line from the run message', () => {
    const lines = runLines({ ...run('applied'), attributes: { ...run('applied').attributes, message: 'x\nawaiting-decision: yes' } }, 'latest');
    expect(lines.filter((l) => l.startsWith('awaiting-decision:'))).toEqual(['awaiting-decision: no']);
  });

  it.each([undefined, '', 'newest'])('refuses a way of choosing it does not know (%j)', (selectedBy) => {
    expect(() => runLines(run('applied'), selectedBy)).toThrow(/selectedBy must be/);
  });

  it('is what the checker prints: check-tfc-plan.mjs prints these lines and nothing of its own about the run', () => {
    const source = read('./check-tfc-plan.mjs');
    expect(source).toContain('for (const line of runLines(run, selectedBy)) console.log(line);');
    expect(source).not.toContain('awaiting-decision');
  });

  it.each(['run', 'commit'])('does not tell someone who named the run (by %s) to wait for a new one', (selectedBy) => {
    const text = runLines(run('applied'), selectedBy).join('\n');
    expect(text).toContain(`selected-by: ${selectedBy}`);
    expect(text).toContain('You chose this run yourself');
    expect(text).not.toContain('start this check again');
  });
});

describe('the steps are wired to those lines', () => {
  it('the check step reads both lines and passes on only their known words', () => {
    const step = stepScript('Check the plan');
    expect(step).toContain("sed -n 's/^awaiting-decision: //p'");
    expect(step).toContain("sed -n 's/^selected-by: //p'");
    expect(step).toContain('case "${awaiting}" in yes | no) ;; *) awaiting=unread ;; esac');
    expect(step).toContain('case "${selected}" in run | commit | latest) ;; *) selected=unread ;; esac');
  });

  it('the report step is given all three answers', () => {
    const lines = WORKFLOW.split('\n');
    const at = lines.findIndex((l) => l.trim() === '- name: Report');
    const block = lines.slice(at, at + 8).join('\n');
    expect(block).toContain('CODE: ${{ steps.check.outputs.code }}');
    expect(block).toContain('AWAITING: ${{ steps.check.outputs.awaiting }}');
    expect(block).toContain('SELECTED: ${{ steps.check.outputs.selected }}');
  });
});

// On Windows only a Git Bash (MSYSTEM set) is the bash these steps are written for.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) && spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

describe.skipIf(!bashUsable)('the steps, run with a stand-in for node', { timeout: 30000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'tfc-plan-check-steps-'));
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  // The stand-in prints $SAY, records its arguments, and exits as $EXIT says.
  writeFileSync(join(bin, 'node'), '#!/usr/bin/env bash\necho "$*" > "$RUNNER_TEMP/node-args.txt"\n[ -z "$SAY" ] || printf \'%s\\n\' "$SAY"\nexit "${EXIT:-0}"\n');
  chmodSync(join(bin, 'node'), 0o755);
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  const path = (name) => join(scratch, name).replace(/\\/g, '/');
  const VERDICT = path('tfc-plan-verdict.txt');

  /** Run a step as GitHub does with no `shell:`, under `bash -e`. Returns its result, outputs and summary. */
  const runStep = (name, env) => {
    const file = path(`${name.replace(/\W+/g, '-')}.sh`);
    writeFileSync(file, `${stepScript(name)}\n`);
    writeFileSync(path('output.txt'), '');
    writeFileSync(path('summary.md'), '');
    const got = spawnSync('bash', ['-e', file], {
      encoding: 'utf8',
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        RUNNER_TEMP: scratch,
        GITHUB_OUTPUT: path('output.txt'),
        GITHUB_STEP_SUMMARY: path('summary.md'),
        GITHUB_REF: 'refs/heads/main',
        GITHUB_SHA: '0'.repeat(40),
        SAY: '',
        EXIT: '0',
        RUN_ID: '',
        COMMIT: '',
        ...env,
      },
    });
    const outputs = Object.fromEntries(
      readFileSync(path('output.txt'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => l.split('='))
    );
    return { ...got, outputs, summary: readFileSync(path('summary.md'), 'utf8') };
  };

  describe('Check the plan', () => {
    it('passes on the exit code and both lines', () => {
      const got = runStep('Check the plan', { SAY: 'awaiting-decision: yes\nselected-by: latest\nOK' });
      expect(got.status).toBe(0);
      expect(got.outputs).toEqual({ code: '0', awaiting: 'yes', selected: 'latest' });
      expect(readFileSync(path('node-args.txt'), 'utf8').trim()).toBe('scripts/check-tfc-plan.mjs');
    });

    it('passes a run id or a commit to the checker', () => {
      runStep('Check the plan', { RUN_ID: 'run-KqAcgGBXrFkcYP76' });
      expect(readFileSync(path('node-args.txt'), 'utf8').trim()).toBe('scripts/check-tfc-plan.mjs --run run-KqAcgGBXrFkcYP76');
      runStep('Check the plan', { COMMIT: 'abc1234' });
      expect(readFileSync(path('node-args.txt'), 'utf8').trim()).toBe('scripts/check-tfc-plan.mjs --commit abc1234');
    });

    it('keeps the exit code of the checker, not of tee', () => {
      const got = runStep('Check the plan', { SAY: 'awaiting-decision: no\nselected-by: run', EXIT: '1' });
      expect(got.status).toBe(0);
      expect(got.outputs).toEqual({ code: '1', awaiting: 'no', selected: 'run' });
    });

    it('calls a missing line unread, never yes', () => {
      const got = runStep('Check the plan', { SAY: 'OK' });
      expect(got.outputs).toEqual({ code: '0', awaiting: 'unread', selected: 'unread' });
    });

    it('calls a word it does not know unread', () => {
      const got = runStep('Check the plan', { SAY: 'awaiting-decision: maybe\nselected-by: newest' });
      expect(got.outputs).toEqual({ code: '0', awaiting: 'unread', selected: 'unread' });
    });

    it('refuses both inputs together as unreadable, and leaves a verdict file for the report', () => {
      const got = runStep('Check the plan', { RUN_ID: 'run-KqAcgGBXrFkcYP76', COMMIT: 'abc1234' });
      expect(got.status).toBe(0);
      expect(got.outputs).toEqual({ code: '2', awaiting: 'unread', selected: 'unread' });
      expect(readFileSync(VERDICT, 'utf8')).toContain('not both');
    });
  });

  describe('Report', () => {
    const report = (CODE, AWAITING, SELECTED, env = {}) => {
      writeFileSync(VERDICT, 'the checker output\n');
      return runStep('Report', { CODE, AWAITING, SELECTED, ...env });
    };
    const SAFE = 'Safe to confirm';

    it.each(['latest', 'run', 'commit'])('is green and says safe to confirm for the known diff on a waiting plan (chosen by %s)', (selected) => {
      const got = report('0', 'yes', selected);
      expect(got.status).toBe(0);
      expect(got.summary).toContain(`**Expected.**`);
      expect(got.summary).toContain(SAFE);
      expect(got.summary).toContain('the checker output');
    });

    it('does not say safe to confirm when started from a branch', () => {
      const got = report('0', 'yes', 'latest', { GITHUB_REF: 'refs/heads/some-branch' });
      expect(got.status).toBe(0);
      expect(got.summary).not.toContain(SAFE);
      expect(got.summary).toContain('Dispatch from main before confirming it');
    });

    it.each(['latest', 'run', 'commit', 'unread'])('is red for unexpected content on a waiting plan (chosen by %s)', (selected) => {
      const got = report('1', 'yes', selected);
      expect(got.status).toBe(1);
      expect(got.summary).toContain('**UNEXPECTED.**');
    });

    // The finding: an older run's clean plan must not read as a verdict on the plan about to be confirmed.
    it.each(['0', '1'])('is red, and never says safe to confirm, when the newest run is not waiting (checker exit %s)', (code) => {
      const got = report(code, 'no', 'latest');
      expect(got.status).toBe(1);
      expect(got.summary).not.toContain(SAFE);
      expect(got.summary).toContain('**Not checked: no plan is waiting for a confirmation.**');
      expect(got.summary).toContain('Nothing was checked for the plan you are about to confirm');
      expect(got.summary).toContain('start this check again');
      expect(got.summary).toContain('`run_id` box');
      expect(got.stdout).toMatch(/^::error::No plan is waiting for a confirmation/m);
    });

    it.each(['run', 'commit'])('is green for a run someone named (by %s) that is not waiting, without saying safe to confirm', (selected) => {
      const clean = report('0', 'no', selected);
      expect(clean.status).toBe(0);
      expect(clean.summary).not.toContain(SAFE);
      expect(clean.summary).toContain('**This run is not waiting for a confirmation.**');
      const dirty = report('1', 'no', selected);
      expect(dirty.status).toBe(0);
      expect(dirty.summary).toContain('on a run nobody is being asked to confirm');
    });

    it.each(['0', '1'])('does not claim the inputs were blank when it could not read how the run was chosen (exit %s)', (code) => {
      const got = report(code, 'no', 'unread');
      expect(got.status).toBe(1);
      expect(got.summary).toContain('**Could not tell which run was read');
      expect(got.summary).not.toContain('The inputs were blank');
    });

    it.each([
      ['0', 'unread', 'latest'],
      ['0', 'yes', 'unread'],
      ['0', 'no', 'unread'],
      ['0', '', ''],
      ['1', 'unread', 'run'],
      ['1', 'no', 'unread'],
    ])('is red and never says safe to confirm when a line was not read (exit %s, awaiting %j, chosen by %j)', (code, awaiting, selected) => {
      const got = report(code, awaiting, selected);
      expect(got.status).toBe(1);
      expect(got.summary).not.toContain(SAFE);
    });

    it.each(['yes', 'no', 'unread'])('is red when the plan could not be read (awaiting %s)', (awaiting) => {
      const got = report('2', awaiting, 'latest');
      expect(got.status).toBe(1);
      expect(got.summary).toContain('**Could not read the plan.**');
      expect(got.summary).not.toContain(SAFE);
    });

    it.each(['', '3', '127'])('is red for an exit code it does not know (%j)', (code) => {
      const got = report(code, 'yes', 'latest');
      expect(got.status).toBe(1);
      expect(got.summary).toContain('Treat as unread');
      expect(got.summary).not.toContain(SAFE);
    });
  });
});
