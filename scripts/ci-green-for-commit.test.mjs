/**
 * The deploy goes ahead only on a green `CI` run of the commit being
 * deployed.
 *
 * The direction of every doubtful case is the point: a run still going, a
 * state or ending this does not know, a missing run, a missing input and a
 * GitHub error must each stop or hold the deploy, never let it through.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { CI_WORKFLOW, POLL_SECONDS, START_AGAIN, WAIT_MINUTES, decide, listCiRuns, missingInputMessage, newestRun, waitForGreen } from './ci-green-for-commit.mjs';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

/** One workflow run, in the shape GitHub lists them. */
const run = (status, conclusion, more = {}) => ({
  status,
  conclusion,
  head_sha: SHA,
  event: 'push',
  head_branch: 'main',
  run_number: 1,
  created_at: '2026-12-25T06:00:00Z',
  html_url: 'https://github.com/example/repo/actions/runs/1',
  ...more,
});

describe('decide', () => {
  it('is green only for a completed run that succeeded', () => {
    expect(decide([run('completed', 'success')]).verdict).toBe('green');
  });

  it('waits while the run is going, queued or in a state it does not know', () => {
    for (const status of ['in_progress', 'queued', 'waiting', 'requested', 'pending', 'something-new', '', undefined]) {
      expect(decide([run(status, null)]).verdict, String(status)).toBe('wait');
    }
  });

  it('waits when no run is listed yet', () => {
    expect(decide([]).verdict).toBe('wait');
    expect(decide(undefined).verdict).toBe('wait');
  });

  it('refuses a cancelled run, and says to re-run it or to start the deploy again', () => {
    const answer = decide([run('completed', 'cancelled')]);
    expect(answer.verdict).toBe('refuse');
    // ci.yml no longer lets a newer push to main cancel the run (2026-12-30), so the reason must not blame one.
    expect(answer.reason).toMatch(/A newer push to main does not cancel it/);
    expect(answer.reason).not.toMatch(/newer push to main replaced it/);
    // The way out when nothing newer was merged: run the cancelled CI run again.
    expect(answer.reason).toMatch(/Re-run that CI run/);
    // The way out when main has moved on: a new deploy, which takes the newest commit.
    expect(answer.reason).toContain(START_AGAIN);
    // "Re-run jobs" keeps the refused commit, so the advice must not send anyone there.
    expect(START_AGAIN).toMatch(/Run workflow button on main \(not Re-run jobs/);
  });

  it('refuses every other ending, known or not', () => {
    for (const conclusion of ['failure', 'timed_out', 'action_required', 'neutral', 'skipped', 'stale', 'startup_failure', 'something-new', '', null, undefined]) {
      const answer = decide([run('completed', conclusion)]);
      expect(answer.verdict, String(conclusion)).toBe('refuse');
      expect(answer.reason, String(conclusion)).toMatch(/main is not green/);
      expect(answer.reason, String(conclusion)).toContain(START_AGAIN);
    }
  });

  it('reads the newest run when a commit has more than one', () => {
    const older = run('completed', 'success', { run_number: 1, created_at: '2026-12-25T06:00:00Z' });
    const newer = run('completed', 'failure', { run_number: 2, created_at: '2026-12-25T07:00:00Z' });
    expect(decide([older, newer]).verdict).toBe('refuse');
    expect(decide([newer, older]).verdict).toBe('refuse');
    expect(newestRun([older, newer])).toBe(newer);
  });

  it('falls back to the run number when the times are equal or missing', () => {
    const first = run('completed', 'success', { run_number: 7, created_at: undefined });
    const second = run('in_progress', null, { run_number: 8, created_at: undefined });
    expect(newestRun([second, first])).toBe(second);
    expect(decide([first, second]).verdict).toBe('wait');
  });

  it('carries the run link, and an empty one when GitHub gives none', () => {
    expect(decide([run('completed', 'success')]).url).toBe('https://github.com/example/repo/actions/runs/1');
    expect(decide([run('completed', 'success', { html_url: 42 })]).url).toBe('');
  });
});

describe('missingInputMessage', () => {
  const good = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'example/repo', GITHUB_SHA: SHA };

  it('is null when everything is there', () => {
    expect(missingInputMessage(good)).toBeNull();
  });

  it('refuses without a token, a repository or a full commit id', () => {
    expect(missingInputMessage({ ...good, GITHUB_TOKEN: '' })).toMatch(/GITHUB_TOKEN/);
    expect(missingInputMessage({ ...good, GITHUB_REPOSITORY: 'no-slash' })).toMatch(/GITHUB_REPOSITORY/);
    expect(missingInputMessage({ ...good, GITHUB_REPOSITORY: 'a/b/c' })).toMatch(/GITHUB_REPOSITORY/);
    expect(missingInputMessage({ ...good, GITHUB_SHA: 'abc1234' })).toMatch(/GITHUB_SHA/);
    expect(missingInputMessage({ ...good, GITHUB_SHA: `${SHA}&event=pull_request` })).toMatch(/GITHUB_SHA/);
    expect(missingInputMessage({})).toMatch(/GITHUB_TOKEN/);
  });
});

describe('listCiRuns', () => {
  const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  it('asks for the push runs of ci.yml on main for the commit, with the token', async () => {
    const seen = [];
    const fetchImpl = async (url, options) => {
      seen.push({ url, options });
      return { ok: true, status: 200, json: async () => ({ workflow_runs: [] }) };
    };
    await listCiRuns({ token: 'tok', repository: 'example/repo', sha: SHA, fetchImpl });
    expect(seen).toHaveLength(1);
    const url = new URL(seen[0].url);
    expect(url.origin).toBe('https://api.github.com');
    expect(url.pathname).toBe(`/repos/example/repo/actions/workflows/${CI_WORKFLOW}/runs`);
    expect(url.searchParams.get('head_sha')).toBe(SHA);
    expect(url.searchParams.get('event')).toBe('push');
    expect(url.searchParams.get('branch')).toBe('main');
    expect(seen[0].options.headers.Authorization).toBe('Bearer tok');
  });

  it("drops a run of another commit, a pull request's run and a run of another branch, whatever GitHub returned", async () => {
    const mine = run('completed', 'failure');
    const body = {
      workflow_runs: [
        run('completed', 'success', { head_sha: OTHER }),
        run('completed', 'success', { event: 'pull_request' }),
        run('completed', 'success', { head_branch: 'feature' }),
        null,
        mine,
      ],
    };
    const runs = await listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl: answer(200, body) });
    expect(runs).toEqual([mine]);
    expect(decide(runs).verdict).toBe('refuse');
  });

  // ci.yml also runs every night and can be started by hand, on the same
  // commit a merge left on main. Those are not the merge's run: a newer red
  // nightly run must not refuse a deploy the merge's own run cleared, and a
  // newer green one must not clear a merge whose own run is red.
  it("never reads the nightly run or a run started by hand, however new: only the merge's own push run decides", async () => {
    const later = { run_number: 9, created_at: '2026-12-26T03:47:00Z' };
    const list = (pushed, others) => listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl: answer(200, { workflow_runs: [...others, pushed] }) });
    const green = run('completed', 'success');
    const greenRuns = await list(green, [run('completed', 'failure', { event: 'schedule', ...later }), run('in_progress', null, { event: 'workflow_dispatch', ...later })]);
    expect(greenRuns).toEqual([green]);
    expect(decide(greenRuns).verdict).toBe('green');
    const red = run('completed', 'failure');
    const redRuns = await list(red, [run('completed', 'success', { event: 'schedule', ...later }), run('completed', 'success', { event: 'workflow_dispatch', ...later })]);
    expect(redRuns).toEqual([red]);
    expect(decide(redRuns).verdict).toBe('refuse');
  });

  it('throws on an error status and on a body that is not a list of runs', async () => {
    await expect(listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl: answer(403, {}) })).rejects.toThrow(/403/);
    await expect(listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl: answer(200, {}) })).rejects.toThrow(/without a list/);
    await expect(listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl: answer(200, null) })).rejects.toThrow(/without a list/);
  });

  it('throws when the request itself fails (no network, or abandoned as too slow)', async () => {
    const fetchImpl = async () => {
      throw new Error('fetch failed');
    };
    await expect(listCiRuns({ token: 't', repository: 'example/repo', sha: SHA, fetchImpl })).rejects.toThrow(/fetch failed/);
  });
});

describe('waitForGreen', () => {
  /** A `list` that gives each answer in turn (an Error is thrown), then repeats the last. */
  const sequence = (...answers) => {
    let calls = 0;
    const list = async () => {
      const next = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      if (next instanceof Error) throw next;
      return next;
    };
    return { list, calls: () => calls };
  };
  /** A clock that only a sleep (and `tick`) moves, so a test runs in no time. */
  const sleeper = () => {
    const slept = [];
    let clock = 0;
    return {
      sleep: async (ms) => {
        slept.push(ms);
        clock += ms;
      },
      now: () => clock,
      tick: (ms) => {
        clock += ms;
      },
      slept,
    };
  };

  it('goes ahead at once on a green run, without sleeping', async () => {
    const { list, calls } = sequence([run('completed', 'success')]);
    const { sleep, slept, now } = sleeper();
    expect((await waitForGreen({ list, sleep, now })).verdict).toBe('green');
    expect(calls()).toBe(1);
    expect(slept).toEqual([]);
  });

  it('waits through a run that is going and goes ahead when it turns green', async () => {
    const { list, calls } = sequence([], [run('queued', null)], [run('in_progress', null)], [run('completed', 'success')]);
    const { sleep, slept, now } = sleeper();
    expect((await waitForGreen({ list, sleep, now })).verdict).toBe('green');
    expect(calls()).toBe(4);
    expect(slept).toEqual([POLL_SECONDS * 1000, POLL_SECONDS * 1000, POLL_SECONDS * 1000]);
  });

  it('stops waiting the moment the run ends red or cancelled', async () => {
    for (const conclusion of ['failure', 'cancelled']) {
      const { list, calls } = sequence([run('in_progress', null)], [run('completed', conclusion)]);
      const { sleep, now } = sleeper();
      expect((await waitForGreen({ list, sleep, now })).verdict, conclusion).toBe('refuse');
      expect(calls(), conclusion).toBe(2);
    }
  });

  it('refuses when the run is still going after the wait, and never waits longer than the wait', async () => {
    const { list, calls } = sequence([run('in_progress', null)]);
    const { sleep, slept, now } = sleeper();
    const answer = await waitForGreen({ list, sleep, now });
    expect(answer.verdict).toBe('refuse');
    expect(answer.reason).toMatch(new RegExp(`after ${WAIT_MINUTES} minutes`));
    expect(answer.reason).toContain(START_AGAIN);
    expect(calls()).toBe((WAIT_MINUTES * 60) / POLL_SECONDS + 1);
    expect(slept.reduce((sum, ms) => sum + ms, 0)).toBe(WAIT_MINUTES * 60 * 1000);
  });

  it('measures the wait on the clock, so slow answers from GitHub cannot stretch it', async () => {
    // Every read takes 20 s, the longest a request is given.
    const clock = sleeper();
    let calls = 0;
    const list = async () => {
      calls += 1;
      clock.tick(20_000);
      return [run('in_progress', null)];
    };
    const answer = await waitForGreen({ list, sleep: clock.sleep, now: clock.now });
    expect(answer.verdict).toBe('refuse');
    // No read starts after the wait is over, so the whole thing ends within the wait plus one read.
    expect(clock.now()).toBeLessThanOrEqual(WAIT_MINUTES * 60 * 1000 + 20_000);
    expect(calls).toBeLessThan((WAIT_MINUTES * 60) / POLL_SECONDS + 1);
  });

  it('refuses when no run ever appears', async () => {
    const { list } = sequence([]);
    const { sleep, now } = sleeper();
    const answer = await waitForGreen({ list, sleep, now, waitMinutes: 1, pollSeconds: 30 });
    expect(answer.verdict).toBe('refuse');
    expect(answer.reason).toMatch(/no CI run is listed/);
  });

  it('asks once more after one failed read, and throws on two in a row', async () => {
    const once = sequence(new Error('GitHub answered 502'), [run('completed', 'success')]);
    const first = sleeper();
    expect((await waitForGreen({ list: once.list, sleep: first.sleep, now: first.now })).verdict).toBe('green');

    const twice = sequence(new Error('GitHub answered 502'), new Error('GitHub answered 503'), [run('completed', 'success')]);
    const second = sleeper();
    await expect(waitForGreen({ list: twice.list, sleep: second.sleep, now: second.now })).rejects.toThrow(/503/);
    expect(twice.calls()).toBe(2);
  });

  it('throws when the only read left fails, and never reports green from a failed read', async () => {
    const { list } = sequence(new Error('GitHub answered 500'));
    const { sleep, now } = sleeper();
    await expect(waitForGreen({ list, sleep, now, waitMinutes: 0 })).rejects.toThrow(/500/);
  });
});

describe('started as a script, it never ends quietly without checking', () => {
  const SCRIPT = fileURLToPath(new URL('./ci-green-for-commit.mjs', import.meta.url));
  /** Run the script with exactly these inputs and nothing inherited that could stand in for them. */
  const start = (path, env) => spawnSync(process.execPath, [path], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 20_000 });

  it('exits 1 with an error line when it has no token', () => {
    const result = start(SCRIPT, { GITHUB_REPOSITORY: 'example/repo', GITHUB_SHA: SHA });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^::error::GITHUB_TOKEN is not set/);
  });

  it('exits 1 when the commit is not a full commit id', () => {
    const result = start(SCRIPT, { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'example/repo', GITHUB_SHA: 'abc1234' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/GITHUB_SHA/);
  });

  // Started through a symbolic link, an unresolved path would not match the
  // module's own address, main() would not run, and the step would pass
  // having checked nothing.
  it('still runs, and still refuses, when started through a symbolic link to its folder', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ci-green-link-'));
    try {
      const link = join(folder, 'scripts');
      // 'junction' is the kind of link Windows lets anyone make; elsewhere the word is ignored.
      symlinkSync(dirname(SCRIPT), link, 'junction');
      // The second start keeps the link's own address, which the resolved path alone would miss.
      for (const NODE_OPTIONS of ['', '--preserve-symlinks-main']) {
        const result = start(join(link, 'ci-green-for-commit.mjs'), { GITHUB_REPOSITORY: 'example/repo', GITHUB_SHA: SHA, NODE_OPTIONS });
        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/^::error::GITHUB_TOKEN is not set/);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('deploy-functions.yml runs the check before anything is changed', () => {
  const workflow = readFileSync(fileURLToPath(new URL('../.github/workflows/deploy-functions.yml', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
  const NAME = 'Refuse to deploy until CI is green on this commit';
  const at = (text) => workflow.indexOf(text);
  const step = workflow.slice(at(`- name: ${NAME}`), at('- name: Refuse to deploy while a Terraform apply is running'));

  it('has the step, and it runs this script with the run token, the repository and the commit', () => {
    expect(at(`- name: ${NAME}`)).toBeGreaterThan(-1);
    expect(step).toMatch(/^\s+node scripts\/ci-green-for-commit\.mjs \| tee /m);
    expect(step).toMatch(/GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
    // GITHUB_REPOSITORY and GITHUB_SHA are set by the runner; the step must not replace them.
    expect(step).not.toMatch(/GITHUB_SHA:/);
    expect(step).not.toMatch(/GITHUB_REPOSITORY:/);
  });

  it('cannot be skipped: no condition, and a failure is not allowed to pass', () => {
    expect(step).not.toMatch(/^\s+if:/m);
    expect(step).not.toMatch(/continue-on-error/);
  });

  it('runs after the checkout and Node.js are there, and before the Terraform check, the Azure sign-in and any firewall window', () => {
    const mine = at(`- name: ${NAME}`);
    for (const earlier of ['- name: Checkout', '- name: Setup Node.js']) {
      expect(at(earlier), earlier).toBeGreaterThan(-1);
      expect(at(earlier), earlier).toBeLessThan(mine);
    }
    for (const later of ['- name: Refuse to deploy while a Terraform apply is running', 'uses: azure/login@', 'access-restriction add', 'network-rule add']) {
      expect(at(later), later).toBeGreaterThan(mine);
    }
  });

  it("has a limit of its own that covers the wait, and the job's token may read workflow runs", () => {
    const limit = Number(/timeout-minutes: (\d+)/.exec(step)?.[1]);
    expect(limit).toBeGreaterThan(WAIT_MINUTES);
    expect(workflow).toMatch(/\n {6}actions: read/);
  });
});
