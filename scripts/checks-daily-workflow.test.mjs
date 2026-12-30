/**
 * checks-daily.yml: the two daily checks in one workflow, each still a check
 * of its own.
 *
 * Until 2026-12-30 the two were separate files (check-swa-certificates.yml
 * and cloudflare-dns-audit.yml). Putting them in one file is safe only while
 * each job keeps what its own workflow gave it, and a file with several jobs
 * makes it easy to lose that without noticing: a permission given at the top
 * reaches every job, a `needs:` makes one check wait for (and be skipped
 * with) another, and a shared concurrency group lets one check hold up the
 * other. This test holds those lines, as checks-weekly-workflow.test.mjs does
 * for the weekly file. The issue steps are held by
 * checks-daily-issue-steps.test.mjs, and the step that chooses the DNS
 * audit's window by checks-daily-window-step.test.mjs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ruleFor } from './lib/workflow-health-assess.mjs';

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
const TEXT = readFileSync(join(WORKFLOWS, 'checks-daily.yml'), 'utf8').replace(/\r\n/g, '\n');
const DOC = parse(TEXT);
const JOBS = DOC.jobs;

/** The `if:` of the job that starts each check: a scheduled run, both checks, or this one by name. */
const picked = (check) => `github.event_name == 'schedule' || inputs.check == 'all' || inputs.check == '${check}'`;

/**
 * Each check as its own workflow had it: the job that starts it, the name
 * the job shows under, its time limit, its concurrency group (the group its
 * workflow had), its environment and everything it is allowed to do.
 */
const CHECKS = [
  {
    check: 'swa-certificates',
    job: 'swa-certificates',
    name: 'Static Web App certificates good for more than 30 days',
    minutes: 5,
    group: 'check-swa-certificates',
    environment: undefined,
    permissions: { contents: 'read' },
  },
  {
    check: 'dns-audit',
    job: 'dns-audit',
    name: 'DNS-record changes on the production zone against the allowlist',
    minutes: 10,
    group: 'cloudflare-dns-audit',
    environment: 'automation',
    permissions: { contents: 'read', issues: 'write', actions: 'read' },
  },
];

const step = (job, name) => JOBS[job].steps.find((s) => s.name === name);

describe('checks-daily.yml: one file, one schedule', () => {
  it('replaced the two files, which are gone', () => {
    for (const old of ['check-swa-certificates.yml', 'cloudflare-dns-audit.yml']) {
      expect(existsSync(join(WORKFLOWS, old)), `${old} still exists, so its check would run twice`).toBe(false);
    }
  });

  it('runs once a day, at the certificate check’s old time, and by hand', () => {
    expect(Object.keys(DOC.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(DOC.on.schedule).toEqual([{ cron: '35 5 * * *' }]);
  });

  it('a run by hand can pick one check, and the list of choices is the list of checks', () => {
    const input = DOC.on.workflow_dispatch.inputs.check;
    expect(input.type).toBe('choice');
    expect(input.default).toBe('all');
    expect(input.options).toEqual(['all', ...CHECKS.map((c) => c.check)]);
  });

  it('titles each run with the check it ran, which is how the workflow health check tells a run of both from a run of one', () => {
    expect(DOC.name).toBe('Daily checks');
    // A scheduled run has no inputs, so its title ends in "all", as a hand-started run of both checks does.
    expect(DOC['run-name']).toBe("Daily checks: ${{ inputs.check || 'all' }}");
    const rule = ruleFor('.github/workflows/checks-daily.yml');
    expect(rule.fullRunTitle).toBe(`${DOC.name}: ${DOC.on.workflow_dispatch.inputs.check.default}`);
    expect(rule.fullRunEvents).toEqual(Object.keys(DOC.on).sort());
    expect(rule.namesFailedJobs).toBe(true);
  });

  it('keeps the DNS audit’s own three inputs, with the defaults they had', () => {
    const { since, before, open_issue: openIssue } = DOC.on.workflow_dispatch.inputs;
    expect(since).toMatchObject({ default: '', required: false });
    expect(before).toMatchObject({ default: '', required: false });
    expect(openIssue).toMatchObject({ type: 'boolean', default: true, required: false });
  });

  it('gives nothing at the top of the file: no permission, no shared concurrency group, no shared env', () => {
    expect(DOC.permissions).toEqual({});
    expect(DOC.concurrency).toBeUndefined();
    expect(DOC.env).toBeUndefined();
  });

  it('shows the owner the one line that starts each check by hand', () => {
    for (const { check } of CHECKS) expect(TEXT).toContain(`#   gh workflow run checks-daily.yml -f check=${check}\n`);
  });
});

describe('checks-daily.yml: each check is still a check of its own', () => {
  it('has the three jobs, and no other', () => {
    expect(Object.keys(JOBS)).toEqual(['swa-certificates', 'swa-certificates-issue', 'dns-audit']);
  });

  it.each(CHECKS)('$check: starts on a scheduled run, on "all", or when picked by name', ({ check, job }) => {
    expect(JOBS[job].if).toBe(picked(check));
  });

  it.each(CHECKS)('$check: waits for no other check, so the other one failing cannot stop or skip it', ({ job }) => {
    expect(JOBS[job].needs).toBeUndefined();
  });

  it.each(CHECKS)('$check: keeps its name, its time limit, its environment and exactly its permissions', ({ job, name, minutes, environment, permissions }) => {
    expect(JOBS[job].name).toBe(name);
    expect(JOBS[job]['timeout-minutes']).toBe(minutes);
    expect(JOBS[job].environment).toBe(environment);
    expect(JOBS[job].permissions).toEqual(permissions);
  });

  it.each(CHECKS)('$check: queues behind its own earlier run only, and never cancels one', ({ job, group }) => {
    expect(JOBS[job].concurrency).toEqual({ group, 'cancel-in-progress': false });
  });

  it('no two jobs share a concurrency group', () => {
    const groups = Object.values(JOBS).map((job) => job.concurrency?.group);
    expect(groups.every(Boolean)).toBe(true);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it('no job continues past its own failure or hides it', () => {
    for (const [key, job] of Object.entries(JOBS)) {
      expect(job['continue-on-error'], key).toBeUndefined();
      for (const s of job.steps) expect(s['continue-on-error'], `${key} / ${s.name}`).toBeUndefined();
    }
  });

  it('only the DNS audit reads a secret or names an environment, and no job may ask GitHub for a sign-in token', () => {
    const readers = Object.entries(JOBS)
      .filter(([, job]) => JSON.stringify(job).includes('secrets.'))
      .map(([key]) => key);
    expect(readers).toEqual(['dns-audit']);
    for (const [key, job] of Object.entries(JOBS)) expect(job.permissions['id-token'], key).toBeUndefined();
  });

  it('takes every value through env:, never an expression in the shell', () => {
    for (const [key, job] of Object.entries(JOBS)) {
      for (const s of job.steps.filter((x) => x.run)) {
        expect(s.run.includes('${{'), `${key} / ${s.name}: an expression inside run: is the template-injection shape`).toBe(false);
        expect(s.shell, `${key} / ${s.name}`).toBeUndefined();
      }
    }
  });

  it.each([
    ['swa-certificates', 'Read the two certificates', 'scripts/check-swa-certificates.mjs'],
    ['dns-audit', 'Read the audit log and judge the DNS-record changes', 'scripts/cloudflare-dns-audit.mjs'],
  ])('%s: reads its script’s exit code through `||`, which `bash -e` does not cut short, and hands it on as an output', (job, name, script) => {
    const lines = step(job, name).run.split('\n').map((line) => line.trim());
    const capture = lines.find((line) => line.startsWith(`node ${script} `));
    expect(capture).toMatch(/ \|\| code=\$\?$/);
    expect(lines).toContain('code=0');
    expect(lines).toContain('echo "exit=${code}" >> "$GITHUB_OUTPUT"');
    expect(lines.at(-1) === 'exit 0' || lines.at(-2) === 'exit 0').toBe(true);
  });

  it('pins every action by full commit and keeps the checkout token out of the workspace', () => {
    const uses = Object.values(JOBS).flatMap((job) => job.steps.filter((s) => s.uses));
    expect(uses.length).toBeGreaterThan(0);
    for (const s of uses) expect(s.uses).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    for (const s of uses.filter((x) => x.uses.startsWith('actions/checkout@'))) expect(s.with['persist-credentials']).toBe(false);
  });
});

describe('checks-daily.yml: the certificate check is two jobs, so only main holds the token that can write', () => {
  const issue = JOBS['swa-certificates-issue'];

  it('the check job can only read, and hands the exit code and the report on', () => {
    expect(JOBS['swa-certificates'].outputs).toEqual({ exit: '${{ steps.certs.outputs.exit }}', report: '${{ steps.certs.outputs.report }}' });
    expect(step('swa-certificates', 'Read the two certificates').env.ORIGIN_HOST).toBe('${{ vars.STATIC_WEB_APP_DEFAULT_HOSTNAME }}');
  });

  it('the issue job runs only for main, after its check ended in success or failure, and never when the check was skipped or cancelled', () => {
    expect(issue.needs).toBe('swa-certificates');
    // A skipped check (a run by hand of the DNS audit alone) and a cancelled
    // one (its concurrency group can cancel a waiting run of it) hand on no
    // exit code, which the issue step reports as a problem. So the job names
    // the two results it accepts, not the ones it refuses.
    expect(issue.if).toBe("${{ !cancelled() && (needs.swa-certificates.result == 'success' || needs.swa-certificates.result == 'failure') && github.ref == 'refs/heads/main' }}");
  });

  it('keeps its name and time limit, and holds issues: write and nothing else', () => {
    expect(issue.name).toBe('Open, update or close the certificate issue');
    expect(issue['timeout-minutes']).toBe(5);
    expect(issue.permissions).toEqual({ issues: 'write' });
    expect(issue.environment).toBeUndefined();
  });

  it('checks out nothing and uses no action, so no code from the repository runs beside that token', () => {
    expect(issue.steps.filter((s) => s.uses)).toEqual([]);
    expect(issue.steps.map((s) => s.name)).toEqual(['Write the report to a file', 'Open, update or close the certificate issue']);
  });

  it('reads the report and the exit code from the job it needs', () => {
    expect(step('swa-certificates-issue', 'Write the report to a file').env.REPORT_B64).toBe('${{ needs.swa-certificates.outputs.report }}');
    expect(step('swa-certificates-issue', 'Open, update or close the certificate issue').env.CERTS_EXIT).toBe('${{ needs.swa-certificates.outputs.exit }}');
  });
});

describe('checks-daily.yml: the DNS audit starts its window where its own last scheduled success left off', () => {
  const window = step('dns-audit', 'Choose the window');

  it('reads the scheduled runs of this file, not of the file the audit used to be', () => {
    expect(window.run).toContain('actions/workflows/checks-daily.yml/runs?event=schedule&per_page=20');
    expect(TEXT).not.toContain('--workflow cloudflare-dns-audit.yml');
  });

  it('asks about this job by the name it shows under, so a red certificate check does not widen the window', () => {
    expect(window.env.AUDIT_JOB).toBe(JOBS['dns-audit'].name);
    expect(window.run).toContain('select(.name == $name and .conclusion == "success")');
    expect(JOBS['dns-audit'].permissions.actions).toBe('read');
  });

  it('still lets a manual run switch the issue off, and a scheduled run never', () => {
    const escalate = step('dns-audit', 'Open or update the issue on an unexpected change');
    expect(escalate.if).toBe("steps.audit.outputs.exit == '2' && (github.event_name != 'workflow_dispatch' || inputs.open_issue)");
  });

  it('passes the window, the token and the settings to the script through env, as before', () => {
    const audit = step('dns-audit', 'Read the audit log and judge the DNS-record changes');
    expect(audit.env).toMatchObject({
      CLOUDFLARE_AUDIT_LOG_TOKEN: '${{ secrets.CLOUDFLARE_AUDIT_LOG_TOKEN }}',
      CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}',
      TFC_TOKEN: '${{ secrets.TFC_TOKEN }}',
      SINCE: '${{ steps.window.outputs.since }}',
      BEFORE: '${{ inputs.before }}',
    });
  });
});
