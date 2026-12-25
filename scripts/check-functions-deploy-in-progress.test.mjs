/**
 * The monitor believes an open host storage window only once no functions
 * deploy holds it (#1205).
 *
 * Two halves. The script is held to its contract: a run in progress is
 * named, none is none, and a history it could not read is neither. Then the
 * monitor's own step is run, in bash, against a stubbed `az`, `node` and
 * `sleep`, through the 2026-10-15 collision and the cases around it, because
 * the waiting rule is shell code and the defect was in the order of reads.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import {
  findDeploysInProgress,
  formatRuns,
  MAX_RUNS,
  run,
} from './check-functions-deploy-in-progress.mjs';
import { DEPLOY_WORKFLOW } from './check-registered-functions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SCRIPT = join(HERE, 'check-functions-deploy-in-progress.mjs');
const MONITOR = 'monitor-functions-registered.yml';
const STEP = 'Are the functions registered?';
/** A workflow file's text, by file name. */
const workflow = (name) => readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8');

const ENV = { GITHUB_TOKEN: 't0ken', GITHUB_REPOSITORY: 'saulpatinojr/HCW-HybridCloudWorks' };
const LIVE = {
  id: 38819173840,
  run_number: 312,
  status: 'in_progress',
  run_started_at: '2026-10-15T22:44:44Z',
  html_url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/38819173840',
};

/**
 * A fake GitHub API. The unfiltered runs listing answers with `runs`; a
 * listing asked with `status=in_progress` answers with `filtered` (empty
 * unless given, as on 2026-11-05); a run read by id answers with `byId[id]`,
 * or with its entry in `runs` when `byId` has none. `answers` is the
 * sequence of HTTP statuses, one per call, the last repeating; `'drop'`
 * throws as a dropped connection does.
 */
function github({ runs = [], filtered = [], byId = {}, answers = [200], body } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const status = answers[Math.min(calls.length, answers.length) - 1];
    if (status === 'drop') throw new TypeError('fetch failed');
    const ok = status >= 200 && status < 300;
    const id = /\/actions\/runs\/(\d+)$/.exec(url)?.[1];
    const json = async () => {
      if (body) return body;
      if (id) return byId[id] ?? runs.find((run) => String(run.id) === id) ?? { message: 'Not Found' };
      return { workflow_runs: url.includes('status=in_progress') ? filtered : runs };
    };
    return { ok, status, json };
  };
  return { fetchImpl, calls };
}
/** The calls that read a run by id, as their ids. */
const readsById = (calls) => calls.map((c) => /\/actions\/runs\/(\d+)$/.exec(c.url)?.[1]).filter(Boolean);
/** findDeploysInProgress with no pause before its retry. */
const find = (fetchImpl) => findDeploysInProgress({ token: 't0ken', owner: 'o', repo: 'r', fetchImpl, retryDelayMs: 0 });

describe('findDeploysInProgress', () => {
  it('lists the newest runs of the deploy workflow with no status filter, then reads the live one by id, with the token and a timeout', async () => {
    const { fetchImpl, calls } = github({ runs: [LIVE] });
    await find(fetchImpl);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe(`https://api.github.com/repos/o/r/actions/workflows/${DEPLOY_WORKFLOW}/runs?per_page=${MAX_RUNS}`);
    expect(calls[1].url).toBe(`https://api.github.com/repos/o/r/actions/runs/${LIVE.id}`);
    for (const call of calls) {
      expect(call.init.headers.Authorization).toBe('Bearer t0ken');
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('2026-11-05: the status=in_progress listing answers empty while run 42096627372 is in progress, and the run is still found', async () => {
    // Deploy run #213 was in progress from 19:43:48Z to 19:47:42Z. Monitor run
    // 42096833406 asked the filtered listing at 19:45:51Z and 19:46:53Z and
    // was told `none` both times; the unfiltered listing and the run's own
    // record said `in_progress`. The check must answer from those.
    const run213 = {
      id: 42096627372,
      run_number: 213,
      status: 'in_progress',
      conclusion: null,
      run_started_at: '2026-11-05T19:43:37Z',
      html_url: 'https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/42096627372',
    };
    const finished = (id, run_number) => ({ ...run213, id, run_number, status: 'completed', conclusion: 'success' });
    const { fetchImpl, calls } = github({ runs: [run213, finished(42070388649, 212), finished(41735292895, 211)], filtered: [] });
    const got = await run({ env: ENV, fetchImpl });
    expect(got.code).toBe(1);
    expect(got.lines[0]).toBe('deploy run #213 in progress');
    expect(got.lines[1]).toContain(run213.html_url);
    expect(calls.some((c) => c.url.includes('status=in_progress'))).toBe(false);
    expect(readsById(calls)).toEqual(['42096627372', '42070388649', '41735292895']);
  });

  it('reads every listed run by id, and believes the record, not the listing', async () => {
    // The listing can lag the run: one it shows as queued or waiting may be
    // in progress by now, one it shows as in progress may have ended, and
    // one it shows as completed may have been re-run under the same id. A
    // status it does not show at all, or one this script has never heard
    // of, is read the same way.
    const { fetchImpl, calls } = github({
      runs: [
        { ...LIVE, id: 1, status: 'queued' },
        { ...LIVE, id: 2, status: 'in_progress' },
        { ...LIVE, id: 3, status: 'waiting' },
        { ...LIVE, id: 4, status: 'completed' },
        { ...LIVE, id: 5, status: null },
        { ...LIVE, id: 6, status: 'some_new_status' },
      ],
      byId: {
        1: { ...LIVE, id: 1, run_number: 401, status: 'in_progress' },
        2: { ...LIVE, id: 2, run_number: 402, status: 'completed', conclusion: 'success' },
        3: { ...LIVE, id: 3, run_number: 403, status: 'waiting' },
        4: { ...LIVE, id: 4, run_number: 404, status: 'in_progress', run_attempt: 2 },
        5: { ...LIVE, id: 5, run_number: 405, status: 'in_progress' },
        6: { ...LIVE, id: 6, run_number: 406, status: 'completed', conclusion: 'cancelled' },
      },
    });
    const got = await find(fetchImpl);
    expect(got.map((r) => r.id)).toEqual([1, 4, 5]);
    expect(got[0].run_number).toBe(401);
    expect(readsById(calls)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('a re-run of an older run is seen while it is within the newest MAX_RUNS', async () => {
    // "Re-run jobs" keeps a run's id and place in the listing.
    const older = Array.from({ length: MAX_RUNS - 1 }, (_, i) => ({ ...LIVE, id: 900 - i, run_number: 900 - i, status: 'completed' }));
    const rerun = { ...LIVE, id: 100, run_number: 100, status: 'in_progress' };
    const { fetchImpl, calls } = github({ runs: [...older, rerun] });
    expect((await find(fetchImpl)).map((r) => r.run_number)).toEqual([100]);
    expect(calls[0].url).toContain(`per_page=${MAX_RUNS}`);
  });

  it('a listed run whose record cannot be read is unreadable, not none', async () => {
    const { fetchImpl } = github({ runs: [LIVE], answers: [200, 404] });
    await expect(find(fetchImpl)).rejects.toThrow(/404/);
  });

  it('asks once more after a 5xx, a 429 or a dropped connection, and takes that answer', async () => {
    for (const first of [502, 429, 'drop']) {
      const { fetchImpl, calls } = github({ runs: [LIVE], answers: [first, 200] });
      expect((await find(fetchImpl)).map((r) => r.id)).toEqual([LIVE.id]);
      // The listing twice, then the run by id.
      expect(calls).toHaveLength(3);
    }
  });

  it('the read by id gets the same one retry', async () => {
    const { fetchImpl, calls } = github({ runs: [LIVE], answers: [200, 502, 200] });
    expect((await find(fetchImpl)).map((r) => r.id)).toEqual([LIVE.id]);
    expect(calls).toHaveLength(3);
    const failing = github({ runs: [LIVE], answers: [200, 503] });
    await expect(find(failing.fetchImpl)).rejects.toThrow(/503/);
    expect(failing.calls).toHaveLength(3);
  });

  it('gives up after the second failure, naming it', async () => {
    const { fetchImpl, calls } = github({ answers: [503] });
    await expect(find(fetchImpl)).rejects.toThrow(/503/);
    expect(calls).toHaveLength(2);
    await expect(find(github({ answers: ['drop'] }).fetchImpl)).rejects.toThrow(/did not answer/);
  });

  it('does not retry a refusal, which asking again will not change', async () => {
    const { fetchImpl, calls } = github({ answers: [403] });
    await expect(find(fetchImpl)).rejects.toThrow(/403/);
    expect(calls).toHaveLength(1);
  });

  it('keeps only runs that are in progress, whatever the listing returned', async () => {
    const { fetchImpl, calls } = github({ runs: [{ ...LIVE, id: 1, status: 'completed' }, LIVE, { ...LIVE, id: 2, status: 'waiting' }] });
    expect((await find(fetchImpl)).map((r) => r.id)).toEqual([LIVE.id]);
    expect(readsById(calls)).toEqual(['1', String(LIVE.id), '2']);
  });

  it('skips a listed run without a usable id rather than asking GitHub for it', async () => {
    const { fetchImpl, calls } = github({ runs: [{ ...LIVE, id: undefined }, { ...LIVE, id: 'abc' }] });
    expect(await find(fetchImpl)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('refuses a payload without a workflow_runs array rather than reading it as none', async () => {
    const { fetchImpl } = github({ body: { message: 'Not Found' } });
    await expect(find(fetchImpl)).rejects.toThrow(/workflow_runs/);
  });
});

describe('formatRuns', () => {
  it('reads no run as none, exit 0', () => {
    expect(formatRuns([])).toEqual({ code: 0, lines: ['none'] });
  });

  it('names one run, with its URL, exit 1', () => {
    const got = formatRuns([LIVE]);
    expect(got.code).toBe(1);
    expect(got.lines[0]).toBe('deploy run #312 in progress');
    expect(got.lines[1]).toContain(LIVE.html_url);
    expect(got.lines[1]).toContain('started 2026-10-15T22:44:44Z');
  });

  it('counts several', () => {
    expect(formatRuns([LIVE, { ...LIVE, id: 9, run_number: 313 }]).lines[0]).toBe('2 deploy runs in progress');
  });
});

describe('run', () => {
  it('exits 1 naming a deploy in progress', async () => {
    const got = await run({ env: ENV, fetchImpl: github({ runs: [LIVE] }).fetchImpl });
    expect(got.code).toBe(1);
  });

  it('exits 0 when none is', async () => {
    expect((await run({ env: ENV, fetchImpl: github().fetchImpl })).code).toBe(0);
  });

  it('exits 2, not 0, when GitHub refuses', async () => {
    const got = await run({ env: ENV, fetchImpl: github({ answers: [403] }).fetchImpl });
    expect(got.code).toBe(2);
    expect(got.lines[0]).toBe('unreadable');
    expect(got.lines[1]).toContain('403');
  });

  it('exits 2 without a token or a repository', async () => {
    expect((await run({ env: {} })).code).toBe(2);
    expect((await run({ env: { GITHUB_TOKEN: 't0ken', GITHUB_REPOSITORY: 'no-slash' } })).code).toBe(2);
  });

  it('exits 2 on any argument', async () => {
    expect((await run({ args: ['--bogus'], env: ENV })).code).toBe(2);
  });
});

describe('the CLI actually executes', () => {
  it('exits 2 and says why when it has no token', () => {
    const got = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT, env: { PATH: process.env.PATH } });
    expect(got.status).toBe(2);
    expect(got.stdout.split('\n')[0]).toBe('unreadable');
  });

  it('still runs when started through a symbolic link to its folder', () => {
    // Started through a link, the script once took itself for an imported
    // module, ran nothing and ended with exit 0, which a step reads as "no
    // deploy in progress".
    const folder = mkdtempSync(join(tmpdir(), 'deploy-in-progress-link-'));
    try {
      const link = join(folder, 'scripts');
      // 'junction' is the kind of link Windows lets anyone make; elsewhere the word is ignored.
      symlinkSync(HERE, link, 'junction');
      // The second start keeps the link's own address, which the resolved path alone would miss.
      for (const flags of [[], ['--preserve-symlinks-main']]) {
        const got = spawnSync(process.execPath, [...flags, join(link, 'check-functions-deploy-in-progress.mjs')], { encoding: 'utf8', cwd: ROOT, env: { PATH: process.env.PATH } });
        expect(got.status).toBe(2);
        expect(got.stdout.split('\n')[0]).toBe('unreadable');
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('the workflows hold the premise this script relies on', () => {
  it(`${DEPLOY_WORKFLOW} opens and closes the storage window inside its one job`, () => {
    // The window is bounded by the run only while it lives in the run's one
    // job, and closes in an always() step there.
    const text = workflow(DEPLOY_WORKFLOW);
    const jobs = text.slice(text.indexOf('\njobs:')).match(/^ {2}[a-z][a-z-]*:$/gm);
    expect(jobs).toEqual(['  deploy:']);
    expect(text).toMatch(/^ {6}- name: Open storage firewall window for this runner$/m);
    const close = text.slice(text.search(/^ {6}- name: Close storage firewall window$/m));
    expect(close.split('\n')[1]).toMatch(/if: \$\{\{ always\(\)/);
  });

  it('the monitor asks before it believes an open window, and does not share the deploy concurrency group', () => {
    const text = workflow(MONITOR);
    expect(text).toMatch(/deployout=\$\(node scripts\/check-functions-deploy-in-progress\.mjs\)/);
    expect(text).not.toMatch(/group: function-app-host/);
    expect(text).toMatch(/^ {6}actions: read\b/m);
  });
});

/** Leading whitespace, in characters. */
const indentOf = (line) => line.length - line.trimStart().length;

/** The `run: |` script of the step with this name, dedented. */
function stepScript(source, name) {
  const lines = String(source).split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  const runAt = lines.findIndex((l, i) => i > start && /^\s*run: \|\s*$/.test(l));
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() && indentOf(line) <= indentOf(lines[runAt])) break;
    body.push(line);
  }
  const indent = Math.min(...body.filter((l) => l.trim()).map(indentOf));
  return body.map((l) => l.slice(indent)).join('\n');
}

// On Windows only a Git Bash (MSYSTEM set) is the bash this step is written
// for; System32's bash is WSL, which cannot see these paths.
const bashUsable =
  (process.platform !== 'win32' || Boolean(process.env.MSYSTEM)) &&
  spawnSync('bash', ['-c', 'true'], { encoding: 'utf8' }).status === 0;

/**
 * Stubs for every command the step runs that would leave the machine. Each
 * answer comes from a sequence file in $STATE, one line per call, the last
 * line repeating; every call is logged, and `sleep` only records its length.
 */
const STUBS = {
  az: `#!/usr/bin/env bash
pop() { f="$STATE/$1.seq"; first=$(head -n 1 "$f"); if [ "$(wc -l < "$f")" -gt 1 ]; then tail -n +2 "$f" > "$f.tmp"; mv "$f.tmp" "$f"; fi; printf '%s\\n' "$first"; }
echo "az $*" >> "$STATE/calls"
case "$*" in
  *"function list"*) printf 'func-site-prod-cus-01/healthCheck\\n' ;;
  *"access-restriction show"*) echo '{}' ;;
  *AzureWebJobsStorage*) echo 0 ;;
  *RUNTIME_CONFIG_WRITER*) echo azapi-strip ;;
  *"storage account show"*) pop netaction ;;
  *"network-rule list"*) pop cirules ;;
  *) echo "unexpected az $*" >&2; exit 9 ;;
esac
`,
  node: `#!/usr/bin/env bash
pop() { f="$STATE/$1.seq"; first=$(head -n 1 "$f"); if [ "$(wc -l < "$f")" -gt 1 ]; then tail -n +2 "$f" > "$f.tmp"; mv "$f.tmp" "$f"; fi; printf '%s' "$first"; }
echo "node $*" >> "$STATE/calls"
case "$1" in
  *check-registered-functions.mjs) cat > /dev/null; echo "1 of 1" ;;
  *check-ci-access-windows.mjs) cat > /dev/null; echo "none" ;;
  *check-functions-deploy-in-progress.mjs)
    case "$(pop deploys)" in
      0) echo none ;;
      1) echo "deploy run #312 in progress"; echo "- deploy run #312 of \\\`deploy-functions.yml\\\`: https://example.invalid/runs/38819173840"; exit 1 ;;
      2) echo unreadable; echo "Whether a functions deploy is in progress could not be read: GitHub answered 502"; exit 2 ;;
      crash) exit 1 ;;
      silent) exit 0 ;;
      odd) echo "something else" ;;
    esac ;;
  *) echo "unexpected node $*" >&2; exit 9 ;;
esac
`,
  sleep: `#!/usr/bin/env bash
echo "$1" >> "$STATE/sleeps"
`,
};

// A minute per case: the hung deploy is forty polls, each a process, and
// process start is slow on Windows and on a loaded runner.
describe.skipIf(!bashUsable)('the monitor step, run against a stubbed estate', { timeout: 60000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'monitor-deploy-wait-'));
  // Run from a file, not `bash -c`: Windows re-quotes a three-hundred-line
  // argument on its way into Git Bash and the step arrives cut short.
  // Forward slashes, which Git Bash and Linux both read as the same path.
  const script = join(scratch, 'step.sh').replace(/\\/g, '/');
  writeFileSync(script, `${stepScript(workflow(MONITOR), STEP)}\n`);
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  /**
   * The step's exit status, report, sleeps and calls for these answer
   * sequences. Under `bash -e`, as GitHub runs a step with no `shell:`.
   */
  const monitor = ({ netaction, cirules, deploys = ['0'], stor = 'stsitefuncprodcus01' }) => {
    const state = mkdtempSync(join(scratch, 'state-'));
    writeFileSync(join(state, 'netaction.seq'), `${netaction.join('\n')}\n`);
    writeFileSync(join(state, 'cirules.seq'), `${cirules.join('\n')}\n`);
    writeFileSync(join(state, 'deploys.seq'), `${deploys.join('\n')}\n`);
    const summary = join(state, 'summary.md');
    const result = spawnSync('bash', ['-e', script], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000,
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        STATE: state,
        APP: 'func-site-prod-cus-01',
        RG: 'rg-web-site-prod-cus',
        STOR: stor,
        GITHUB_STEP_SUMMARY: summary,
        ...ENV,
      },
    });
    const read = (name) => (existsSync(join(state, name)) ? readFileSync(join(state, name), 'utf8') : '');
    return {
      status: result.status,
      report: read('summary.md'),
      out: `${result.stdout}${result.stderr}`,
      sleeps: read('sleeps').split('\n').filter(Boolean),
      storageReads: read('calls').split('\n').filter((l) => l.includes('storage account show')).length,
      deployReads: read('calls').split('\n').filter((l) => l.includes('check-functions-deploy-in-progress')).length,
    };
  };

  it('2026-10-15: open mid-deploy, it waits and passes as soon as the deploy closes its window', () => {
    // The run is still in progress at the second read (it ran on 40 s past
    // its close step), but the window is closed, and that is the question.
    const got = monitor({ netaction: ['Allow', 'Allow', 'Deny'], cirules: ['1', '1', '0'], deploys: ['1'] });
    expect(got.out).toContain('waiting for it to close its own window');
    expect(got.sleeps).toEqual(['30', '30']);
    expect(got.storageReads).toBe(3);
    expect(got.deployReads).toBe(2);
    expect(got.report).toContain('| Host storage default action | Deny | ✅ |');
    expect(got.report).toContain('| IP rules on host storage | 0 | ✅ |');
    expect(got.status).toBe(0);
  });

  it('an orphan left by a deploy that ended during the wait is ❌, not held', () => {
    // A deploy force-cancelled mid-wait: the run ends, its close step never
    // ran, and the window stays open with nothing left to close it.
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['1', '0'] });
    expect(got.sleeps).toEqual(['30', '60']);
    expect(got.storageReads).toBe(3);
    expect(got.report).toContain('| Host storage default action | **Allow** | ❌ |');
    expect(got.report).toContain('| IP rules on host storage | **1** | ❌ |');
    expect(got.status).toBe(1);
  });

  it('a deploy that starts during the minute of grace is waited for, not paged', () => {
    const got = monitor({ netaction: ['Allow', 'Allow', 'Deny'], cirules: ['1', '1', '0'], deploys: ['0', '1'] });
    expect(got.sleeps).toEqual(['60', '30']);
    expect(got.report).toContain('| IP rules on host storage | 0 | ✅ |');
    expect(got.status).toBe(0);
  });

  it('an orphan: open with no deploy running, still open a minute later, is ❌', () => {
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['0'] });
    expect(got.sleeps).toEqual(['60']);
    expect(got.storageReads).toBe(2);
    expect(got.report).toContain('| Host storage default action | **Allow** | ❌ |');
    expect(got.report).toContain('| IP rules on host storage | **1** | ❌ |');
    expect(got.status).toBe(1);
  });

  it('a run closing its window as it was read passes on the read a minute later', () => {
    // Deny already set and the rule not yet removed: the order the close
    // step runs in, with the run ended before the history was asked.
    const got = monitor({ netaction: ['Deny', 'Deny'], cirules: ['1', '0'], deploys: ['0'] });
    expect(got.sleeps).toEqual(['60']);
    expect(got.report).toContain('| IP rules on host storage | 0 | ✅ |');
    expect(got.status).toBe(0);
  });

  it('a deploy still holding the window after twenty minutes is ⚠️, named, not ❌', () => {
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['1'] });
    expect(got.sleeps).toHaveLength(40);
    expect(got.sleeps.every((s) => s === '30')).toBe(true);
    expect(got.report).toContain('| Host storage default action | **Allow**, held by a deploy in progress | ⚠️ |');
    expect(got.report).toContain('| IP rules on host storage | **1**, held by a deploy in progress | ⚠️ |');
    expect(got.report).toContain('https://example.invalid/runs/38819173840');
    // No row is ❌; the guidance under the table mentions the mark in prose.
    expect(got.report).not.toMatch(/\| ❌ \|$/m);
    expect(got.status).toBe(1);
  });

  it('one unreadable poll mid-deploy keeps the wait going rather than paging', () => {
    const got = monitor({ netaction: ['Allow', 'Allow', 'Allow', 'Deny'], cirules: ['1', '1', '1', '0'], deploys: ['1', '2', '1'] });
    expect(got.sleeps).toEqual(['30', '30', '30']);
    expect(got.report).toContain('| Host storage default action | Deny | ✅ |');
    expect(got.status).toBe(0);
  });

  it('GitHub going quiet mid-deploy is ⚠️ after three unreadable polls, naming the run and why', () => {
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['1', '2'] });
    expect(got.sleeps).toEqual(['30', '30', '30']);
    expect(got.report).toContain('| Host storage default action | **Allow**, held by a deploy in progress | ⚠️ |');
    expect(got.report).toContain('https://example.invalid/runs/38819173840');
    expect(got.report).toContain('could not be read: GitHub answered 502');
    expect(got.report).not.toMatch(/\| ❌ \|$/m);
    expect(got.status).toBe(1);
  });

  it('a run history it cannot read does not excuse an open window', () => {
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['2'] });
    expect(got.sleeps).toEqual(['60']);
    expect(got.report).toContain('| Host storage default action | **Allow** | ❌ |');
    expect(got.report).toContain('could not be read: GitHub answered 502');
    expect(got.status).toBe(1);
  });

  it('a deploy check that crashes with exit 1 is unreadable, not a deploy in progress', () => {
    // Node exits 1 by itself when the script fails to load. Read as "in
    // progress", that would hold an orphan as ⚠️ for twenty minutes.
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: ['crash'] });
    expect(got.sleeps).toEqual(['60']);
    expect(got.report).toContain('| Host storage default action | **Allow** | ❌ |');
    expect(got.report).toContain('The deploy check exited 1 without naming a run: no output');
    expect(got.status).toBe(1);
  });

  it('a deploy check that exits 0 without saying "none" is unreadable, not "no deploy"', () => {
    // A script that starts but runs none of its check ends with 0 and prints
    // nothing. Read as "none", an open window would be reported as an orphan
    // on the word of a check that never ran.
    for (const [answer, shown] of [['silent', 'no output'], ['odd', 'something else']]) {
      const got = monitor({ netaction: ['Allow'], cirules: ['1'], deploys: [answer] });
      expect(got.report, answer).toContain(`The deploy check exited 0 without saying "none": ${shown}`);
      expect(got.status, answer).toBe(1);
    }
  });

  it('a closed window costs no wait and no question about deploys', () => {
    const got = monitor({ netaction: ['Deny'], cirules: ['0'] });
    expect(got.sleeps).toEqual([]);
    expect(got.storageReads).toBe(1);
    expect(got.deployReads).toBe(0);
    expect(got.status).toBe(0);
  });

  it('with no storage account configured, the firewall is not read at all', () => {
    const got = monitor({ netaction: ['Allow'], cirules: ['1'], stor: '' });
    expect(got.storageReads).toBe(0);
    expect(got.deployReads).toBe(0);
    expect(got.report).not.toContain('Host storage');
    expect(got.status).toBe(0);
  });
});
