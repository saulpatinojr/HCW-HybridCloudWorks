/**
 * The issue steps of checks-daily.yml, run for real: the certificate check's
 * (#1929) and the DNS audit's (#1681).
 *
 * Until the two daily workflows became one, each step did all of its work in
 * shell, and two test files (check-swa-certificates-steps.test.mjs and
 * cloudflare-dns-audit-steps.test.mjs) ran that shell against a stand-in
 * `gh`. Finding the issue now belongs to scripts/sync-issue.mjs, for both,
 * and so does everything else the certificate step did. That script's own
 * cases are in sync-issue.test.mjs: the author rule, the title that ends in
 * a date, and the rule for not posting the same report twice. What is held
 * here is the half that stayed in the workflow:
 *
 * - the certificate step: which state each exit code turns into, the
 *   arguments it passes, and the text it writes for the issue;
 * - the DNS audit step: the same, and its own rule for when to comment (an
 *   entry that is in no earlier report), which is still shell and is run
 *   here against a stand-in `gh`, with the real script's `renderReport`
 *   writing the report, so the findings line is the one the script writes.
 *   It never closes its issue, and the tests hold that line too.
 *
 * Each step's shell is taken out of the workflow and run with `bash -e`, as
 * a runner does. A stand-in `node` first on the path records the arguments
 * it was started with and, asked to find the issue, answers with the number
 * the test set. So no test here starts the real script or the real `gh`.
 *
 * Needs bash, and jq for the DNS audit's rule. Where either is missing the
 * run tests are skipped and say so in their name; on GitHub Actions a test
 * fails instead, so they cannot be skipped there by accident.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findBashTools, parseJobs } from './lib/workflow-text.mjs';
import { FINDINGS_MARKER, ISSUE_TITLE_PREFIX, renderReport } from './cloudflare-dns-audit.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = readFileSync(join(REPO, '.github', 'workflows', 'checks-daily.yml'), 'utf8').replace(/\r\n/g, '\n');
const JOBS = parseJobs(TEXT);
const jobOf = (key) => JOBS.find((job) => job.key === key);
const stepOf = (job, name) => job?.steps.find((s) => s.name === name);

const CERT_JOB = jobOf('swa-certificates-issue');
const DECODE_STEP = 'Write the report to a file';
const CERT_STEP = 'Open, update or close the certificate issue';
const CERT_TITLE = 'Static Web App certificate needs attention: hybridcloudworks.com or www';
const decodeStep = stepOf(CERT_JOB, DECODE_STEP);
const cert = stepOf(CERT_JOB, CERT_STEP);

const DNS_JOB = jobOf('dns-audit');
const DNS_STEP = 'Open or update the issue on an unexpected change';
const dns = stepOf(DNS_JOB, DNS_STEP);

const REPO_NAME = 'saulpatinojr/HCW-HybridCloudWorks';
const RUN_URL = `https://github.com/${REPO_NAME}/actions/runs/1`;
const BOT = 'github-actions[bot]';
const SCRIPT = 'scripts/sync-issue.mjs';

/** The `<name>: write` grants of one job, as the file has them. */
const writeGrants = (job) => job.lines.filter((l) => /^\s+[\w-]+:\s*write\b/.test(l)).map((l) => l.trim());

describe('checks-daily.yml certificate issue (#1929): its shape', () => {
  it('has the step, last, after the checkout, Node and the report are in place', () => {
    expect(cert?.run, `no step named "${CERT_STEP}"`).toBeDefined();
    expect(CERT_JOB.steps.map((s) => s.name)).toEqual(['Checkout', 'Set up Node.js', DECODE_STEP, CERT_STEP]);
  });

  it('runs on every exit, so a clean run can close the issue', () => {
    expect(cert.if).toBeUndefined();
  });

  it('keys the issue on one fixed title, the Platform label and the workflow as its author, never on search', () => {
    expect(cert.run).toContain(`title="${CERT_TITLE}"`);
    expect(cert.run).toContain('label="Platform"');
    expect(cert.run).toContain(`author="${BOT}"`);
    expect(cert.run).not.toContain('--search');
    expect(cert.run, 'the lookup is the script’s, from the REST list route').not.toContain('gh issue');
  });

  it('grants issues: write to its one job, and no other write', () => {
    expect(TEXT).toMatch(/\npermissions: \{\}\n/);
    expect(writeGrants(CERT_JOB)).toEqual(['issues: write # open, comment on or close the one certificate issue']);
    expect(writeGrants(jobOf('swa-certificates'))).toEqual([]);
  });
});

describe('checks-daily.yml DNS audit issue (#1681): its shape', () => {
  it('has the step, between the audit and the read-failure step', () => {
    expect(dns?.run, `no step named "${DNS_STEP}"`).toBeDefined();
    expect(DNS_JOB.steps.map((s) => s.name).slice(-3)).toEqual(['Read the audit log and judge the DNS-record changes', DNS_STEP, 'Fail the run when the audit log could not be read']);
  });

  it('uses the prefix the script exports, the Security label, and never search', () => {
    expect(dns.run).toContain(`prefix="${ISSUE_TITLE_PREFIX}"`);
    expect(dns.run).toContain('label="Security"');
    expect(dns.run).not.toContain('--search');
    expect(dns.run, 'the lookup is the script’s, from the REST list route').not.toContain('gh issue list');
  });

  it('looks for the findings line the script writes, in the workflow’s own posts only', () => {
    expect(dns.run).toContain(`'/^${FINDINGS_MARKER}/{p;q;}'`);
    expect(dns.run).toContain(`hashes=\${key#"${FINDINGS_MARKER} "}`);
    expect(dns.run).toContain(`select(.user.login == "${BOT}")`);
  });

  it('never closes the issue: a quiet day says nothing about the edit already reported', () => {
    const lines = DNS_JOB.lines.filter((l) => !l.trim().startsWith('#')).join('\n');
    expect(lines).not.toContain('gh issue close');
    expect(lines).not.toMatch(/--state\s+closed/);
    expect(lines).not.toMatch(/-X\s+PATCH/);
  });

  it('does not widen the job: issues: write is the one write it holds', () => {
    expect(writeGrants(DNS_JOB)).toEqual(['issues: write # open or comment on the one unexpected-change issue']);
  });
});

describe('checks-daily.yml: only the two jobs that keep an issue may write one', () => {
  it('no other job holds issues: write, or calls the issue script', () => {
    const holders = JOBS.filter((job) => writeGrants(job).some((grant) => grant.startsWith('issues:'))).map((job) => job.key);
    expect(holders).toEqual(['swa-certificates-issue', 'dns-audit']);
    const callers = JOBS.filter((job) => job.steps.some((s) => String(s.run ?? '').includes(SCRIPT))).map((job) => job.key);
    expect(callers).toEqual(['swa-certificates-issue', 'dns-audit']);
  });
});

const TOOLS = findBashTools();
const JQ_READY = spawnSync('jq', ['--version'], { encoding: 'utf8' }).status === 0;
const DNS_READY = TOOLS.ready && JQ_READY;
const SKIPPED = TOOLS.ready ? '' : ` (SKIPPED here: ${TOOLS.why}; they run on GitHub Actions)`;
const DNS_SKIPPED = DNS_READY ? '' : ` (SKIPPED here: ${TOOLS.ready ? 'jq is not on the path' : TOOLS.why}; they run on GitHub Actions)`;
const forward = (path) => path.replace(/\\/g, '/');

describe('checks-daily.yml issue steps: bash and jq are there', () => {
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash and jq are present, so the tests below run', () => {
    expect(TOOLS.ready, TOOLS.why).toBe(true);
    expect(JQ_READY).toBe(true);
  });
});

/** A stand-in for node: it records its arguments, one line joined by `|`, fails when the test says so, and answers `--state find` with the number the test set. */
const FAKE_NODE = [
  '#!/usr/bin/env bash',
  '(IFS="|"; printf "%s\\n" "$*") >> "$NODE_LOG"',
  'if [ "${FAKE_NODE_EXIT:-0}" != "0" ]; then exit "$FAKE_NODE_EXIT"; fi',
  'case " $* " in *" --state find "*) printf "%s\\n" "${FAKE_FOUND:-}" ;; esac',
  '',
].join('\n');

/**
 * A stand-in for gh: it records each call, answers `issue create` with a
 * link and the two reads of an issue's earlier reports with what the test
 * set, applying any `--jq` with the real jq (gh uses gojq, which reads these
 * expressions the same way).
 */
const FAKE_GH = [
  '#!/usr/bin/env bash',
  '(IFS="|"; printf "%s\\n" "$*") >> "$GH_LOG"',
  'expr=""',
  'args=("$@")',
  'for i in "${!args[@]}"; do [ "${args[$i]}" = "--jq" ] && expr="${args[$((i + 1))]}"; done',
  'case "$1 $2" in',
  `  "issue create") echo "https://github.com/${REPO_NAME}/issues/99"; exit 0 ;;`,
  '  "api "*/comments*) [ -n "$FAKE_API_FAILS" ] && exit 1; answer="$FAKE_COMMENTS" ;;',
  '  "api "*/issues/*) answer="$FAKE_ISSUE" ;;',
  '  *) exit 0 ;;',
  'esac',
  'if [ -n "$expr" ]; then jq -r "$expr" <<< "$answer"; else printf "%s\\n" "$answer"; fi',
  '',
].join('\n');

/** A folder with the two stand-ins first on the path, and a way to run one step's shell in a fresh folder of its own. */
function makeBench(prefix) {
  const work = forward(mkdtempSync(join(tmpdir(), prefix)));
  mkdirSync(`${work}/bin`);
  writeFileSync(`${work}/bin/node`, FAKE_NODE, { mode: 0o755 });
  writeFileSync(`${work}/bin/gh`, FAKE_GH, { mode: 0o755 });
  let runs = 0;
  const lines = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean);

  /** Runs `step` with `files` written into its folder and `env` set; returns the calls made, split into arguments. */
  function run(step, files, env) {
    const dir = `${work}/run-${++runs}`;
    mkdirSync(dir);
    for (const [name, text] of Object.entries({ ...files, 'node.log': '', 'gh.log': '' })) writeFileSync(`${dir}/${name}`, text);
    const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', step.run], {
      cwd: REPO,
      env: { ...process.env, PATH: `${work}/bin:${process.env.PATH}`, RUNNER_TEMP: dir, NODE_LOG: `${dir}/node.log`, GH_LOG: `${dir}/gh.log`, GH_TOKEN: 'not-a-real-token', REPO: REPO_NAME, RUN_URL, ...env },
      encoding: 'utf8',
    });
    const split = (file) => lines(`${dir}/${file}`).map((line) => line.split('|'));
    const body = existsSync(`${dir}/issue.md`) ? readFileSync(`${dir}/issue.md`, 'utf8') : '';
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, node: split('node.log'), gh: split('gh.log'), body, dir };
  }
  return { work, run, remove: () => rmSync(work, { recursive: true, force: true }) };
}

describe.skipIf(!TOOLS.ready)(`checks-daily.yml certificate report hand-off: run with bash -e${SKIPPED}`, () => {
  function decode(b64) {
    const dir = forward(mkdtempSync(join(tmpdir(), 'daily-cert-decode-')));
    try {
      const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', decodeStep.run], {
        env: { ...process.env, RUNNER_TEMP: dir, REPORT_B64: b64, CHECK_RESULT: 'failure' },
        encoding: 'utf8',
      });
      return { status: result.status, text: readFileSync(`${dir}/swa-certs.md`, 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('writes the report the check job encoded, byte for byte', () => {
    const report = '## Static Web App certificates\n\n| a | b |\n\n<!-- swa-cert-check state: x=ok/none -->\n';
    expect(decode(Buffer.from(report).toString('base64'))).toEqual({ status: 0, text: report });
  });

  it.each([
    ['an empty report', ''],
    ['a report that is not base64', '!!!not base64!!!'],
  ])('%s becomes a short one saying so, and the step still succeeds', (_why, b64) => {
    expect(decode(b64)).toEqual({ status: 0, text: '## Static Web App certificates\n\nThe check job (failure) passed on no report; see its log.\n' });
  });
});

describe.skipIf(!TOOLS.ready)(`checks-daily.yml certificate issue (#1929): run with bash -e${SKIPPED}`, () => {
  const STATE = '<!-- swa-cert-check state: hybridcloudworks.com=warn/expiring:2027-02-23 www.hybridcloudworks.com=ok/none:2027-05-01 -->';
  const SUMMARY = `## Static Web App certificates\n\n| x | y |\n\n${STATE}\n`;
  const SAME = [SCRIPT, '--repo', REPO_NAME];
  let bench;
  beforeAll(() => {
    bench = makeBench('daily-cert-issue-');
  });
  afterAll(() => bench.remove());

  const runCert = (exit, nodeExit = 0) => bench.run(cert, { 'swa-certs.md': SUMMARY }, { CERTS_EXIT: String(exit), FAKE_NODE_EXIT: String(nodeExit) });

  it('needs action (exit 1): one call that reports, by label, exact title and author, with a second label for a new issue and no repeat of the same state', () => {
    const got = runCert(1);
    expect(got.status, got.stderr).toBe(0);
    expect(got.node).toEqual([
      [...SAME, '--state', 'open', '--label', 'Platform', '--add-label', 'owner-gated', '--title', CERT_TITLE, '--author', BOT, '--update', 'comment', '--skip-repeat', '<!-- swa-cert-check state:', '--body-file', `${got.dir}/issue.md`],
    ]);
    expect(got.gh, 'the step itself never calls gh').toEqual([]);
  });

  it('the text it writes carries the run, the report with its state line, and how the issue closes', () => {
    const got = runCert(1);
    expect(got.body).toContain(`Daily check, run ${RUN_URL}, `);
    expect(got.body).toContain(STATE);
    expect(got.body).toContain('This issue is closed by the check itself once both certificates are good for more than 30 days again.');
    // The marker the script is told to compare is the start of the line the report carries.
    expect(STATE.startsWith('<!-- swa-cert-check state:')).toBe(true);
  });

  it.each([
    ['an unreadable certificate (exit 2)', 2],
    ['a missing exit output', ''],
  ])('%s is reported, never taken as good', (_why, exit) => {
    const got = runCert(exit);
    expect(got.status, got.stderr).toBe(0);
    expect(got.node).toHaveLength(1);
    expect(got.node[0].slice(3, 5)).toEqual(['--state', 'open']);
  });

  it('good again (exit 0): one call that closes, by the same label, title and author, with a comment naming the run, and no text file is written', () => {
    const got = runCert(0);
    expect(got.status, got.stderr).toBe(0);
    expect(got.node).toEqual([
      [...SAME, '--state', 'closed', '--label', 'Platform', '--title', CERT_TITLE, '--author', BOT, '--close-comment', `Both certificates are good for more than 30 days again: run ${RUN_URL}.`],
    ]);
    expect(got.body).toBe('');
  });

  it('the step fails when the issue script does, on either path', () => {
    expect(runCert(0, 1).status).not.toBe(0);
    expect(runCert(1, 1).status).not.toBe(0);
  });
});

describe.skipIf(!DNS_READY)(`checks-daily.yml DNS audit issue (#1681): run with bash -e${DNS_SKIPPED}`, () => {
  let bench;
  beforeAll(() => {
    bench = makeBench('daily-dns-issue-');
  });
  afterAll(() => bench.remove());

  /** One judged change, in the shape `renderReport` takes. */
  const change = (id) => ({
    id,
    time: '2026-11-10T04:00:00Z',
    actionType: 'create',
    result: 'success',
    actorType: 'user',
    actorContext: 'api_token',
    actorEmail: '',
    actorId: '',
    actorIp: '192.0.2.99',
    tokenName: 'totally-legit',
    tokenId: '',
    actorFields: 'context,ip_address,token_name,type',
    userAgent: 'curl/8',
    method: 'POST',
    recordType: 'TXT',
    recordName: 'x.hybridcloudworks.com',
    nameSource: 'entry',
    verdict: 'UNEXPECTED',
    rule: null,
  });
  /** The script's own report for these entries, over a window that differs per call as a real day's would. */
  const reportOf = (ids, since = '2026-11-09T03:50:00Z') =>
    renderReport({ window: { since, before: '2026-11-10T05:50:00Z', hours: 26 }, entries: ids.length, pages: 1, judged: ids.map((id) => change(id)), settings: {} });
  const keyOf = (text) => text.split('\n').find((l) => l.startsWith(FINDINGS_MARKER));
  /**
   * What the REST API answers for the open issue: its body and author, then
   * its comments, oldest first. Each comment is text the workflow posted, or
   * `{ body, by }` for someone else's.
   */
  const view = (body, ...comments) => ({
    issue: { body, user: { login: BOT } },
    comments: comments.map((c) => (typeof c === 'string' ? { body: c, user: { login: BOT } } : { body: c.body, user: { login: c.by } })),
  });

  function runDns({ report = reportOf(['aaa']), found = '', viewed = view(''), apiFails = false, issueBy = BOT, nodeExit = 0 } = {}) {
    const got = bench.run(dns, { 'dns-audit.md': report }, {
      FAKE_FOUND: found,
      FAKE_NODE_EXIT: String(nodeExit),
      FAKE_ISSUE: JSON.stringify({ ...viewed.issue, user: { login: issueBy } }),
      FAKE_COMMENTS: JSON.stringify(viewed.comments),
      FAKE_API_FAILS: apiFails ? '1' : '',
      // A run of main, as every scheduled run is: the step must not close the issue even here.
      GITHUB_REF: 'refs/heads/main',
    });
    return { ...got, writes: got.gh.filter((call) => call[0] === 'issue'), reads: got.gh.filter((call) => call[0] === 'api') };
  }
  /** What a comment on #12 looks like in the record of `gh` calls. */
  const commentOn12 = (dir) => ['issue', 'comment', '12', '--repo', REPO_NAME, '--body-file', `${dir}/issue.md`];
  const OPEN_WITH_AAA = { found: '12', viewed: view(`first\n${keyOf(reportOf(['aaa']))}`) };

  it('asks the script for the issue number: the Security label, today’s dated title, matched as a dated title, and nothing written', () => {
    const got = runDns();
    expect(got.status, got.stderr).toBe(0);
    expect(got.node).toHaveLength(1);
    expect(got.node[0].slice(0, 7)).toEqual([SCRIPT, '--repo', REPO_NAME, '--state', 'find', '--label', 'Security']);
    expect(got.node[0][8]).toMatch(new RegExp(`^${ISSUE_TITLE_PREFIX} \\(\\d{4}-\\d{2}-\\d{2}\\)$`));
    expect(got.node[0].slice(9)).toEqual(['--match', 'dated-title']);
  });

  it('none open: creates it, dated, with both labels and the report ending in its findings line', () => {
    const got = runDns();
    expect(got.writes).toHaveLength(1);
    expect(got.writes[0].slice(0, 5)).toEqual(['issue', 'create', '--repo', REPO_NAME, '--title']);
    expect(got.writes[0][5]).toMatch(new RegExp(`^${ISSUE_TITLE_PREFIX} \\(\\d{4}-\\d{2}-\\d{2}\\)$`));
    expect(got.writes[0].slice(6)).toEqual(['--label', 'Security', '--label', 'live-check', '--body-file', `${got.dir}/issue.md`]);
    expect(got.body).toContain(RUN_URL);
    expect(keyOf(got.body)).toBe(keyOf(reportOf(['aaa'])));
    expect(got.stdout).toContain(`::warning::Unexpected DNS-record change; opened https://github.com/${REPO_NAME}/issues/99.`);
  });

  it('new entries the open issue does not carry yet: comments on it', () => {
    const got = runDns({ ...OPEN_WITH_AAA, report: reportOf(['bbb']) });
    expect(got.status, got.stderr).toBe(0);
    expect(got.writes).toEqual([commentOn12(got.dir)]);
  });

  it('the same entries read again by the next day’s overlapping window: no new comment', () => {
    const got = runDns({ ...OPEN_WITH_AAA, report: reportOf(['aaa'], '2026-11-10T03:50:00Z') });
    expect(got.status, got.stderr).toBe(0);
    expect(got.writes).toEqual([]);
    expect(got.stdout).toContain('#12 already reports every one of these entries');
  });

  it.each([
    ['one entry of an earlier report, read again alone in the overlap', ['bbb'], view(`first\n${keyOf(reportOf(['aaa', 'bbb']))}`)],
    ['an entry in an older report the workflow posted, not only the newest', ['aaa'], view(`first\n${keyOf(reportOf(['aaa']))}`, `later\n${keyOf(reportOf(['bbb']))}`)],
  ])('%s: no new comment', (_why, ids, viewed) => {
    const got = runDns({ report: reportOf(ids), found: '12', viewed });
    expect(got.status, got.stderr).toBe(0);
    expect(got.writes).toEqual([]);
  });

  /** A hash quoted in a table row of an earlier report: text the actor chose, on a line that is not the findings line. */
  const planted = () => {
    const hash = keyOf(reportOf(['aaa'])).split(' ')[3];
    return `| 2026-11-09T04:00:00Z | token | create | TXT | \`${hash}.hybridcloudworks.com\` | **UNEXPECTED** | \`zzz\` |\n${keyOf(reportOf(['zzz']))}`;
  };
  const withoutFindingsLine = reportOf(['aaa'])
    .split('\n')
    .filter((l) => !l.startsWith(FINDINGS_MARKER))
    .join('\n');

  it.each([
    ['an entry seen before beside one that is new', { report: reportOf(['bbb', 'ccc']), found: '12', viewed: view(`first\n${keyOf(reportOf(['aaa', 'bbb']))}`) }],
    ['a findings line copied into someone else’s comment', { found: '12', viewed: view('opened by hand', { body: `nothing to see\n${keyOf(reportOf(['aaa']))}`, by: 'someone-else' }), issueBy: 'someone-else' }],
    ['a hash quoted elsewhere in an earlier report, not on its findings line', { found: '12', viewed: view(planted()) }],
    ['an issue opened by hand with no body (null)', { found: '12', viewed: view(null) }],
    ['a report without the findings line', { ...OPEN_WITH_AAA, report: withoutFindingsLine }],
  ])('%s: comments', (_why, options) => {
    const got = runDns(options);
    expect(got.status, got.stderr).toBe(0);
    expect(got.writes).toEqual([commentOn12(got.dir)]);
  });

  it('the hash the planted row quotes is a real one, so that case tests what it says', () => {
    expect(keyOf(reportOf(['aaa'])).split(' ')[3]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads the earlier reports through REST, every page of comments', () => {
    const got = runDns({ found: '12' });
    expect(got.reads[0].slice(0, 3)).toEqual(['api', `repos/${REPO_NAME}/issues/12`, '--jq']);
    expect(got.reads[1].slice(0, 4)).toEqual(['api', `repos/${REPO_NAME}/issues/12/comments?per_page=100`, '--paginate', '--jq']);
  });

  it('earlier reports that cannot be read: posts the report anyway, and says so', () => {
    const got = runDns({ ...OPEN_WITH_AAA, apiFails: true });
    expect(got.status, got.stderr).toBe(0);
    expect(got.writes).toEqual([commentOn12(got.dir)]);
    expect(got.stdout).toContain('could not be read, so this one is posted in full');
  });

  it('fails the step, writing nothing, when the issue cannot be looked for', () => {
    const got = runDns({ found: '12', nodeExit: 1 });
    expect(got.status).not.toBe(0);
    expect(got.writes).toEqual([]);
  });

  it.each([
    ['none open', {}],
    ['one open with no report yet', { found: '12' }],
    ['one open that already reports these entries', OPEN_WITH_AAA],
  ])('never closes the issue: %s', (_why, options) => {
    const got = runDns(options);
    expect(got.gh.some((call) => call.includes('close') || call.some((arg) => /state=closed|PATCH/.test(arg)))).toBe(false);
    expect(got.node.some((call) => call.includes('closed'))).toBe(false);
  });
});
