/**
 * The DNS audit's "Choose the window" step in checks-daily.yml, run for real.
 *
 * The audit reads Cloudflare's audit log from where its last successful
 * scheduled run left off. While it was a workflow of its own
 * (cloudflare-dns-audit.yml) "its last successful run" was one question to
 * GitHub. In checks-daily.yml a run is also red when the certificate check
 * is, so the step now asks for each recent scheduled run's jobs and takes
 * the newest run in which the audit's own job succeeded. That loop is new
 * shell, and this file runs it with `bash -e`, as a runner does, against a
 * stand-in `gh` that answers the list of runs and each run's jobs with what
 * the test set, applying `--jq` with the real jq.
 *
 * Needs bash, jq and GNU date. Where one is missing the run tests are
 * skipped and say so in their name; on GitHub Actions a test fails instead.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, parseJobs } from './lib/workflow-text.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = readFileSync(join(REPO, '.github', 'workflows', 'checks-daily.yml'), 'utf8').replace(/\r\n/g, '\n');
const JOB = parseJobs(TEXT).find((job) => job.key === 'dns-audit');
const step = JOB?.steps.find((s) => s.name === 'Choose the window');
const AUDIT = 'DNS-record changes on the production zone against the allowlist';
const CERTS = 'Static Web App certificates good for more than 30 days';

const TOOLS = findBashTools();
const works = (command, args) => TOOLS.ready && spawnSync(command, args, { encoding: 'utf8' }).status === 0;
const READY = works('jq', ['--version']) && works('bash', ['-c', "date -u -d '26 hours ago' +%s"]);
const SKIPPED = READY ? '' : ' (SKIPPED here: bash, jq or GNU date is missing; they run on GitHub Actions)';
const forward = (path) => path.replace(/\\/g, '/');

describe('checks-daily.yml window step: its tools are there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash, jq and GNU date are present, so the tests below run', () => {
    expect(READY).toBe(true);
  });
});

describe.skipIf(!READY)(`checks-daily.yml window step: run with bash -e${SKIPPED}`, () => {
  const HOUR = 3_600_000;
  /** A time `hours` ago, to the second, as the runs API writes it. */
  const ago = (hours) => new Date(Math.floor((Date.now() - hours * HOUR) / 1000) * 1000).toISOString().replace('.000Z', 'Z');
  const seconds = (text) => Date.parse(text) / 1000;
  let work;
  let runs = 0;

  beforeAll(() => {
    work = forward(mkdtempSync(join(tmpdir(), 'daily-window-')));
    mkdirSync(`${work}/bin`);
    // A stand-in for gh: the list of runs comes from $FAKE_RUNS, cut to the
    // newest 20 as `per_page=20` cuts the real answer, and the jobs of run N
    // from the file jobs-N.json beside the log. $FAKE_JOBS_FAIL_ID names one
    // run whose jobs cannot be read.
    writeFileSync(
      `${work}/bin/gh`,
      [
        '#!/usr/bin/env bash',
        'printf "%s\\n" "$2" >> "$GH_LOG"',
        'if [ -n "$FAKE_GH_FAILS" ]; then exit 1; fi',
        'expr=""',
        'args=("$@")',
        'for i in "${!args[@]}"; do [ "${args[$i]}" = "--jq" ] && expr="${args[$((i + 1))]}"; done',
        'case "$2" in',
        '  *"/actions/workflows/"*"per_page=20"*) answer=$(jq -c ".workflow_runs |= .[:20]" <<< "$FAKE_RUNS") ;;',
        '  *"/actions/runs/"*) id="${2#*actions/runs/}"; id="${id%%/*}"; if [ "$id" = "$FAKE_JOBS_FAIL_ID" ]; then exit 1; fi; answer=$(cat "$(dirname "$GH_LOG")/jobs-${id}.json") ;;',
        '  *) echo "the stand-in gh has no answer for $2" >&2; exit 1 ;;',
        'esac',
        'if [ -n "$expr" ]; then jq -r "$expr" <<< "$answer"; else printf "%s\\n" "$answer"; fi',
        '',
      ].join('\n'),
      { mode: 0o755 }
    );
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** One scheduled run: when it started, and how each of its two checks ended. */
  const scheduled = (id, hoursAgo, audit, certs = 'success', status = 'completed') => ({ id, created_at: ago(hoursAgo), status, jobs: [{ name: CERTS, conclusion: certs }, { name: AUDIT, conclusion: audit }] });

  /** Runs the step with these earlier runs (newest first) and returns the `since` it chose and the reads it made. */
  function choose(earlier = [], { since = '', fails = false, jobsFailFor = '' } = {}) {
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    for (const run of earlier) writeFileSync(`${dir}/jobs-${run.id}.json`, JSON.stringify({ jobs: run.jobs }));
    writeFileSync(`${dir}/gh.log`, '');
    writeFileSync(`${dir}/output`, '');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], {
      cwd: REPO,
      env: {
        ...process.env,
        PATH: `${work}/bin:${process.env.PATH}`,
        GH_LOG: `${dir}/gh.log`,
        GITHUB_OUTPUT: `${dir}/output`,
        FAKE_RUNS: JSON.stringify({ workflow_runs: earlier.map(({ id, created_at, status }) => ({ id, created_at, status })) }),
        FAKE_GH_FAILS: fails ? '1' : '',
        FAKE_JOBS_FAIL_ID: String(jobsFailFor),
        GH_TOKEN: 'not-a-real-token',
        REPO: 'saulpatinojr/HCW-HybridCloudWorks',
        SINCE_INPUT: since,
        AUDIT_JOB: step.env.AUDIT_JOB,
      },
      encoding: 'utf8',
    });
    const output = readFileSync(`${dir}/output`, 'utf8').trim();
    const reads = readFileSync(`${dir}/gh.log`, 'utf8').split('\n').filter(Boolean);
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, since: output.replace(/^since=/, ''), output, reads };
  }
  /** How far the chosen start is from `hours` ago, in seconds: the step reads the clock a moment after the test did. */
  const offBy = (got, hours) => Math.abs(seconds(got.since) - seconds(ago(hours)));

  it('a `since` typed in by hand wins outright, and GitHub is not asked anything', () => {
    const got = choose([scheduled(1, 30, 'success')], { since: '2026-12-01' });
    expect(got).toMatchObject({ status: 0, output: 'since=2026-12-01', reads: [] });
  });

  it('refuses a `since` that is neither a date nor a time, before it is written anywhere', () => {
    const got = choose([], { since: '2026-12-01\nexit=0' });
    expect(got.status).not.toBe(0);
    expect(got.output).toBe('');
  });

  it('no earlier scheduled run: a full day and two hours back', () => {
    const got = choose();
    expect(got.status, got.stderr).toBe(0);
    expect(offBy(got, 26)).toBeLessThan(120);
  });

  it('yesterday’s run succeeded: still 26 hours back, never less', () => {
    expect(offBy(choose([scheduled(1, 24, 'success')]), 26)).toBeLessThan(120);
  });

  it('the audit failed for two days: the window starts two hours before the last scheduled run in which it succeeded', () => {
    const got = choose([scheduled(3, 24, 'failure'), scheduled(2, 48, 'failure'), scheduled(1, 72, 'success')]);
    expect(got.status, got.stderr).toBe(0);
    expect(offBy(got, 74)).toBeLessThan(120);
    expect(got.stdout).toContain('last scheduled run in which the audit succeeded: ');
  });

  it('a run that is red only because the certificate check was red still counts: the window does not widen', () => {
    const got = choose([scheduled(2, 24, 'success', 'failure'), scheduled(1, 48, 'success', 'failure')]);
    expect(offBy(got, 26)).toBeLessThan(120);
    // It stopped at the first run whose audit job succeeded, and read no older one.
    expect(got.reads.filter((route) => route.includes('/actions/runs/'))).toHaveLength(1);
  });

  it('a run in which the audit was skipped or cancelled, or that has not finished, is not a success', () => {
    const got = choose([scheduled(4, 2, 'success', 'success', 'in_progress'), scheduled(3, 24, 'skipped'), scheduled(2, 48, 'cancelled'), scheduled(1, 72, 'success')]);
    expect(offBy(got, 74)).toBeLessThan(120);
  });

  it('never more than 14 days back, when the last success among the runs read is older than that', () => {
    // Two runs only, so both are on the page: scheduled runs were missed for weeks.
    expect(offBy(choose([scheduled(2, 24, 'failure'), scheduled(1, 40 * 24, 'success')]), 14 * 24)).toBeLessThan(120);
  });

  /** `count` daily runs, newest first, in each of which the audit failed. */
  const failedDays = (count) => Array.from({ length: count }, (_unused, at) => scheduled(100 + count - at, 24 * (at + 1), 'failure'));

  it('the audit failed in all of the newest 20 runs: the window is the longest allowed, 14 days, not the 26-hour default', () => {
    // The last success is the 21st run back, which a page of 20 does not hold.
    const got = choose([...failedDays(20), scheduled(1, 24 * 21, 'success')]);
    expect(got.status, got.stderr).toBe(0);
    expect(offBy(got, 14 * 24)).toBeLessThan(120);
    expect(got.reads.filter((route) => route.includes('/actions/runs/'))).toHaveLength(20);
    expect(got.stdout).toContain('::warning::The DNS audit succeeded in none of the newest 20 scheduled runs');
    // Twenty-one starts of the stand-in `gh`, which is slow on Windows; the default limit is five seconds.
  }, 60_000);

  it('a few failed runs and no success at all, as in the first days after a broken start: also 14 days', () => {
    expect(offBy(choose(failedDays(3)), 14 * 24)).toBeLessThan(120);
  });

  it('only a run that has not finished yet is no earlier run: 26 hours, and no warning', () => {
    const got = choose([scheduled(1, 1, 'success', 'success', 'in_progress')]);
    expect(offBy(got, 26)).toBeLessThan(120);
    expect(got.stdout).not.toContain('::warning::');
  });

  it('fails the step, choosing nothing, when the jobs of a run cannot be read part-way through', () => {
    const got = choose([scheduled(3, 24, 'failure'), scheduled(2, 48, 'failure'), scheduled(1, 72, 'success')], { jobsFailFor: 2 });
    expect(got.status).not.toBe(0);
    expect(got.output).toBe('');
    expect(got.reads.filter((route) => route.includes('/actions/runs/'))).toHaveLength(2);
  });

  it('asks for the scheduled runs of this file, then one run’s jobs at a time', () => {
    const got = choose([scheduled(7, 24, 'success')]);
    expect(got.reads).toEqual([
      'repos/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/checks-daily.yml/runs?event=schedule&per_page=20',
      'repos/saulpatinojr/HCW-HybridCloudWorks/actions/runs/7/jobs?per_page=100',
    ]);
  });

  it('fails the step, choosing nothing, when the runs cannot be read', () => {
    const got = choose([scheduled(1, 24, 'success')], { fails: true });
    expect(got.status).not.toBe(0);
    expect(got.output).toBe('');
  });
});
