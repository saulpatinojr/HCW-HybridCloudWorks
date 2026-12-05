#!/usr/bin/env node
/**
 * aikido-findings.mjs — how many security findings are open in Aikido?
 *
 * .github/workflows/aikido-findings.yml runs it every Monday and turns its
 * exit into one GitHub issue, kept current, so open findings are worked by a
 * session instead of waiting for someone to look at Aikido.
 *
 * It signs in with the workflow's own Aikido API app (OAuth client
 * credentials, https://apidocs.aikido.dev/reference/authorization), reads
 * `GET /api/public/v1/issues/export?filter_status=open`, counts the open
 * findings in memory and writes ONE public sentence: attention needed, or
 * not. This repository is public, so no count, severity, type, rule,
 * repository, file, package or fix text is ever written; the detail stays in
 * Aikido and on the admin Health page's Security findings tab.
 *
 * Exit codes:
 *   0  no critical or high finding is open and none is past due;
 *   1  at least one is: the issue is opened or commented on;
 *   2  Aikido could not be read (a refused sign-in, an error, a body that is
 *      not a list): "could not check" is never "nothing open";
 *   3  not configured: AIKIDO_WORKFLOW_CLIENT_ID or _SECRET is not set.
 *
 * Environment: AIKIDO_WORKFLOW_CLIENT_ID, AIKIDO_WORKFLOW_CLIENT_SECRET,
 * AIKIDO_REGION (eu, us, au or me; default eu).
 *
 * Usage: node scripts/aikido-findings.mjs [--summary <file>]
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REGIONS = Object.freeze({
  eu: 'https://app.aikido.dev',
  us: 'https://app.us.aikido.dev',
  au: 'https://app.au.aikido.dev',
  me: 'https://app.me.aikido.dev',
});

export const SEVERITIES = Object.freeze(['critical', 'high', 'medium', 'low']);

export const origin = (region) => REGIONS[String(region ?? '').trim().toLowerCase()] ?? REGIONS.eu;

/** Counts from Aikido's open issues. Reads severity, type and deadline only. */
export function count(issues, nowMs) {
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  const byType = {};
  let unclassified = 0;
  let overdue = 0;
  for (const issue of issues) {
    const severity = typeof issue?.severity === 'string' ? issue.severity : '';
    if (SEVERITIES.includes(severity)) bySeverity[severity] += 1;
    else unclassified += 1;
    const type = typeof issue?.type === 'string' && issue.type ? issue.type : 'unknown';
    byType[type] = (byType[type] ?? 0) + 1;
    if (Number.isFinite(issue?.sla_remediate_by) && issue.sla_remediate_by * 1000 < nowMs) overdue += 1;
  }
  return { total: issues.length, bySeverity, byType, unclassified, overdue };
}

/** 0 when nothing critical, high or past due is open; else 1. */
export const verdict = (counts) =>
  counts.bySeverity.critical + counts.bySeverity.high + counts.overdue > 0 ? 1 : 0;

export const HEALTH_TAB_URL = 'https://hybridcloudworks.com/admin/health?tab=security-findings';

/**
 * The public text: whether the weekly scan needs attention, and where to read
 * it. NO counts, severities or types: in a public repository even "1 critical
 * leaked secret, past due" tells a reader what to go looking for. The counts
 * stay in Aikido and on the admin Health page's Security findings tab.
 */
export function renderMarkdown(counts, { today }) {
  const attention = verdict(counts) === 1;
  return `${[
    `## Weekly security scan (${today})`,
    '',
    attention
      ? '**Attention needed.** Read the open findings on the admin Health page (Security findings tab) or in Aikido, fix them in pull requests, and let the next Monday run close this issue.'
      : 'Nothing needs attention.',
    '',
    `Health page: ${HEALTH_TAB_URL}`,
    '',
    'This repository is public, so this text says only whether attention is needed; the findings stay in Aikido.',
  ].join('\n')}\n`;
}

async function readJson(response) {
  try {
    return JSON.parse(await response.text());
  } catch {
    return null;
  }
}

/** `{ counts }`, or `{ failure }` naming the step and status (never a body). */
export async function readAikido({ env, fetchImpl = fetch, nowMs = Date.now() }) {
  const id = String(env.AIKIDO_WORKFLOW_CLIENT_ID ?? '').trim();
  const secret = String(env.AIKIDO_WORKFLOW_CLIENT_SECRET ?? '').trim();
  if (!id || !secret) return { notConfigured: true };
  const base = origin(env.AIKIDO_REGION);
  const basic = Buffer.from(`${id}:${secret}`, 'utf8').toString('base64');
  const signIn = await fetchImpl(`${base}/api/oauth/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(20_000),
  });
  const token = (await readJson(signIn))?.access_token;
  if (!signIn.ok || typeof token !== 'string' || !token) return { failure: `sign-in answered ${signIn.status}` };
  const listed = await fetchImpl(`${base}/api/public/v1/issues/export?format=json&filter_status=open`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(60_000),
  });
  const rows = await readJson(listed);
  if (!listed.ok) return { failure: `the issue export answered ${listed.status}` };
  if (!Array.isArray(rows)) return { failure: 'the issue export was not a list' };
  return { counts: count(rows, nowMs) };
}

async function main(argv) {
  const at = argv.indexOf('--summary');
  const summaryFile = at === -1 ? null : argv[at + 1];
  const today = new Date().toISOString().slice(0, 10);
  let markdown;
  let code;
  try {
    const result = await readAikido({ env: process.env });
    if (result.notConfigured) {
      markdown = '## Weekly security scan\n\nNot configured: the Actions secrets AIKIDO_WORKFLOW_CLIENT_ID and AIKIDO_WORKFLOW_CLIENT_SECRET are not set.\n';
      code = 3;
    } else if (result.failure) {
      markdown = `## Weekly security scan\n\nAikido could not be read: ${result.failure}. Nothing was counted.\n`;
      code = 2;
    } else {
      markdown = renderMarkdown(result.counts, { today });
      code = verdict(result.counts);
    }
  } catch (error) {
    markdown = `## Weekly security scan\n\nAikido could not be reached (${error?.name ?? 'Error'}). Nothing was counted.\n`;
    code = 2;
  }
  process.stdout.write(markdown);
  if (summaryFile) writeFileSync(summaryFile, markdown);
  return code;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2));
}
