/**
 * checks-weekly.yml: four weekly checks in one workflow, each still a check
 * of its own.
 *
 * Until 2026-12-30 the four were separate files (check-drill-age.yml,
 * verify-alert-state.yml, warn-catalogue-due.yml, audit-published-pages.yml).
 * Putting them in one file is safe only while each job keeps what its own
 * workflow gave it, and a file with several jobs makes it easy to lose that
 * without noticing: a permission given at the top reaches every job, a
 * `needs:` makes one check wait for (and be skipped with) another, and a
 * shared concurrency group lets one check hold up the rest. This test holds
 * those lines. The steps themselves are held by the tests that already read
 * them (checks-weekly-issue-steps, workflow-exit-code-steps,
 * missing-secret-steps, azure-ids-secrets, oidc-subjects).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ruleFor } from './lib/workflow-health-assess.mjs';

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
const TEXT = readFileSync(join(WORKFLOWS, 'checks-weekly.yml'), 'utf8').replace(/\r\n/g, '\n');
const DOC = parse(TEXT);
const JOBS = DOC.jobs;

/** The `if:` of the job that starts each check: a scheduled run, every check, or this one by name. */
const picked = (check) => `github.event_name == 'schedule' || inputs.check == 'all' || inputs.check == '${check}'`;

/**
 * Each check as its own workflow had it: the job that starts it, the name
 * the job shows under, its time limit, its concurrency group and everything
 * it is allowed to do.
 */
const CHECKS = [
  { check: 'published-pages', job: 'published-pages', name: 'Crawl the sitemap', minutes: 40, group: 'audit-published-pages', permissions: { contents: 'read' } },
  { check: 'drill-age', job: 'drill-age', name: 'Last Cosmos restore drill within 100 days', minutes: 5, group: 'check-drill-age', permissions: { contents: 'read', issues: 'write' } },
  { check: 'alert-state', job: 'armed', name: 'Is ALERT_READER_CLIENT_ID set?', minutes: 2, group: null, permissions: {} },
  { check: 'catalogue-due', job: 'catalogue-due', name: 'Keep the catalogue-due issue in step with the next 21 days', minutes: 10, group: 'warn-catalogue-due', permissions: { contents: 'read', issues: 'write' } },
];

describe('checks-weekly.yml: one file, one schedule', () => {
  it('replaced the four files, which are gone', () => {
    for (const old of ['check-drill-age.yml', 'verify-alert-state.yml', 'warn-catalogue-due.yml', 'audit-published-pages.yml']) {
      expect(existsSync(join(WORKFLOWS, old)), `${old} still exists, so its check would run twice`).toBe(false);
    }
  });

  it('runs once a week, on Monday after the catalogue refresh, and by hand', () => {
    expect(Object.keys(DOC.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(DOC.on.schedule).toEqual([{ cron: '20 7 * * 1' }]);
    // update-learn-catalogue.yml refreshes the catalogue on Monday at 06:30;
    // the catalogue check must come after it, so a fixed row is not reported.
    const refresh = readFileSync(join(WORKFLOWS, 'update-learn-catalogue.yml'), 'utf8');
    expect(refresh).toContain("- cron: '30 6 * * 1'");
  });

  it('a run by hand can pick one check, and the list of choices is the list of checks', () => {
    const input = DOC.on.workflow_dispatch.inputs.check;
    expect(input.type).toBe('choice');
    expect(input.default).toBe('all');
    expect(input.options).toEqual(['all', ...CHECKS.map((c) => c.check)]);
  });

  it('titles each run with the check it ran, which is how the workflow health check tells a run of everything from a run of one', () => {
    expect(DOC.name).toBe('Weekly checks');
    // A scheduled run has no inputs, so its title ends in "all", as a hand-started run of every check does.
    expect(DOC['run-name']).toBe("Weekly checks: ${{ inputs.check || 'all' }}");
    const rule = ruleFor('.github/workflows/checks-weekly.yml');
    expect(rule.fullRunTitle).toBe(`${DOC.name}: ${DOC.on.workflow_dispatch.inputs.check.default}`);
    expect(rule.fullRunEvents).toEqual(Object.keys(DOC.on).sort());
    expect(rule.namesFailedJobs).toBe(true);
  });

  it('keeps the page crawl’s own two inputs', () => {
    const { only, strict } = DOC.on.workflow_dispatch.inputs;
    expect(only).toMatchObject({ type: 'string', default: '', required: false });
    expect(strict).toMatchObject({ type: 'boolean', default: false, required: false });
  });

  it('gives nothing at the top of the file: no permission, no shared concurrency group, no shared env', () => {
    expect(DOC.permissions).toEqual({});
    expect(DOC.concurrency).toBeUndefined();
    expect(DOC.env).toBeUndefined();
  });
});

describe('checks-weekly.yml: each check is still a check of its own', () => {
  it('has the five jobs, and no other', () => {
    expect(Object.keys(JOBS)).toEqual(['published-pages', 'drill-age', 'armed', 'verify', 'catalogue-due']);
  });

  it.each(CHECKS)('$check: starts on a scheduled run, on "all", or when picked by name', ({ check, job }) => {
    expect(JOBS[job].if).toBe(picked(check));
  });

  it.each(CHECKS)('$check: waits for no other check, so another one failing cannot stop or skip it', ({ job }) => {
    expect(JOBS[job].needs).toBeUndefined();
  });

  it.each(CHECKS)('$check: keeps its name, its time limit and exactly its permissions', ({ job, name, minutes, permissions }) => {
    expect(JOBS[job].name).toBe(name);
    expect(JOBS[job]['timeout-minutes']).toBe(minutes);
    expect(JOBS[job].permissions).toEqual(permissions);
  });

  it.each(CHECKS.filter((c) => c.group))('$check: queues behind its own earlier run only, and never cancels one', ({ job, group }) => {
    expect(JOBS[job].concurrency).toEqual({ group, 'cancel-in-progress': false });
  });

  it('no two jobs share a concurrency group', () => {
    const groups = Object.values(JOBS)
      .map((job) => job.concurrency?.group)
      .filter(Boolean);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it('no job continues past its own failure or hides it', () => {
    for (const [key, job] of Object.entries(JOBS)) {
      expect(job['continue-on-error'], key).toBeUndefined();
      for (const step of job.steps) expect(step['continue-on-error'], `${key} / ${step.name}`).toBeUndefined();
    }
  });
});

describe('checks-weekly.yml: the alert check signs in to Azure as before', () => {
  const verify = JOBS.verify;

  it('needs only the job that asks whether its secret is set, and is skipped with it', () => {
    expect(verify.needs).toBe('armed');
    expect(verify.if).toBe("needs.armed.outputs.armed == 'true'");
  });

  it('keeps its name, time limit, permissions and its per-branch concurrency group', () => {
    expect(verify.name).toBe('Verify alert rule state');
    expect(verify['timeout-minutes']).toBe(10);
    expect(verify.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(verify.concurrency).toEqual({ group: 'verify-alert-state-${{ github.ref }}', 'cancel-in-progress': false });
  });

  it('is the only job that may ask GitHub for a sign-in token', () => {
    const holders = Object.entries(JOBS)
      .filter(([, job]) => job.permissions?.['id-token'])
      .map(([key]) => key);
    expect(holders).toEqual(['verify']);
  });

  it('no job names an environment: one would change the name the alert check signs in under (infra/oidc.tf)', () => {
    for (const [key, job] of Object.entries(JOBS)) expect(job.environment, key).toBeUndefined();
  });

  it('only the alert check’s two jobs read a secret', () => {
    const readers = Object.entries(JOBS)
      .filter(([, job]) => JSON.stringify(job).includes('secrets.'))
      .map(([key]) => key);
    expect(readers).toEqual(['armed', 'verify']);
  });
});
